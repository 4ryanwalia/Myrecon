"""One recoverable Render fallback/finalizer, with cross-process leases."""
import logging
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import config
from core import history, plans, scan_jobs as jobs, scan_workers, store as storage
from services import scan_engine

log = logging.getLogger("myrecon.scan_jobs")
_lock = threading.Lock()
_thread = None
_maintenance_thread = None
_wake = threading.Event()
_refund_settled = set()
# Job id to a running or finished GitHub lookup. Used once by that job's report
# and dropped with the job; never a cache.
_code_checks = {}
_code_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="code-check")


def wake():
    _wake.set()


jobs.set_wake_hook(wake)


def _remember_refund_settled(job_id):
    if len(_refund_settled) >= 512:
        _refund_settled.clear()
    _refund_settled.add((id(storage.store), job_id))


def start_code_check(job):
    """Begin the public commit lookup while a worker is still scanning.

    It takes seconds and needs the server's GitHub token, so it cannot run on
    the worker. Without it the report simply does the lookup itself.
    """
    from services import search
    with _lock:
        if job["id"] not in _code_checks and len(_code_checks) < 8:
            _code_checks[job["id"]] = _code_pool.submit(search.github_commit_emails, job["username"])


def drop_finished_code_checks():
    for job_id in list(_code_checks):
        job = jobs.get(job_id)
        if not job or job.get("status") in jobs.TERMINAL:
            _code_checks.pop(job_id, None)


def refund(job):
    if not job or job.get("status") not in ("failed", "cancelled") or job.get("refund_done"):
        return
    job_id = job["id"]
    if (id(storage.store), job_id) in _refund_settled:
        jobs.mark_refund_done(job_id)
        return
    uid = job.get("uid")
    receipt = plans.job_receipt(uid, job_id)
    if receipt and receipt.get("refunded"):
        _remember_refund_settled(job_id)
        jobs.mark_refund_done(job_id)
        return
    source = job.get("charged") or (receipt or {}).get("source")
    if source and uid:
        plans.refund_full_scan(uid, source, job_id=job_id)
        after = plans.job_receipt(uid, job_id)
        if not after or after.get("refunded"):
            _remember_refund_settled(job_id)
            jobs.mark_refund_done(job_id)
    else:
        # No account, no receipt, or a receipt that charged nothing (unlimited
        # scans): there is nothing to give back, so stop checking this job.
        _remember_refund_settled(job_id)
        jobs.mark_refund_done(job_id)


def execute(job):
    """Heartbeat on a separate thread even while a provider is slow."""
    stop = threading.Event()
    lost = threading.Event()
    job_id, token = job["id"], job["token"]

    def renew():
        while not stop.wait(10):
            try:
                jobs.heartbeat(job_id, token)
            except Exception:
                lost.set()
                return

    monitor = threading.Thread(target=renew, daemon=True)
    monitor.start()
    try:
        if job["status"] == "scanning":
            deadline = (config.SWEEP_EXTENDED_DEADLINE_SECONDS if job["scope"] == "extended"
                        else config.SWEEP_FULL_DEADLINE_SECONDS if job["scope"] == "full" else 120)
            batch, sequence, flushed = [], 0, time.monotonic()
            for rows in scan_engine.enumerate_batches(
                    job["username"], job["scope"], job["deep"], job.get("names", []),
                    concurrency=config.SWEEP_CONCURRENCY, deadline_seconds=deadline,
                    cancelled=lost.is_set):
                batch.extend(rows)
                while len(batch) >= 32:
                    jobs.checkpoint(job_id, token, sequence, batch[:32])
                    del batch[:32]
                    sequence += 1
                    flushed = time.monotonic()
                if batch and (sequence == 0 or time.monotonic() - flushed >= 10):
                    jobs.checkpoint(job_id, token, sequence, batch)
                    batch = []
                    sequence += 1
                    flushed = time.monotonic()
                if lost.is_set():
                    return
            if batch:
                jobs.checkpoint(job_id, token, sequence, batch)
            if not lost.is_set():
                jobs.raw_done(job_id, token)
            return

        from services.search import _run_full, _run_username
        rows, details = jobs.rows(job), jobs.details(job)
        early = _code_checks.pop(job_id, None)
        code_check = (lambda: early.result(timeout=20)) if early else None
        expected = {platform["name"] for platform in scan_engine.catalogue(job["scope"], job["deep"])}
        recorded = {row["platform"] for row in rows}
        missing = expected - recorded
        if job["scope"] == "standard":
            data = _run_username(job["username"], job["deep"], platform_results=rows, details=details,
                                 code_check=code_check)
        else:
            # A fully collected report from the prior release remains useful.
            # Account for current platforms it never checked and historical
            # platforms still represented by its committed rows.
            cov = scan_engine.coverage(rows, len(expected | recorded))
            cov["unchecked"] += len(missing)
            data = _run_full(job["username"], extended=job["scope"] == "extended",
                             sweep_results=(rows, cov), details=details, code_check=code_check)
        if missing:
            data["partial"] = True
            data.setdefault("errors", []).append({
                "source": "username_check", "code": "catalogue_changed", "retryable": True,
                "message": "The platform catalogue changed while this scan was running. Some platforms were not checked."})
        if lost.is_set():
            return
        data["execution"] = {"job_id": job_id, "resumed": job["attempts"] > 2}
        # Only the active delivery buffer lives in memory. No result/history writes.
        try:
            plans.record_scan(job.get("uid"), job_id=job_id)
        except Exception as exc:
            log.warning("Could not update scan count (%s)", type(exc).__name__)
        jobs.finish(job_id, token, data)
        # How long finished scans queue for Render's one report slot. If the
        # wait grows, report preparation is the next thing to move.
        log.info("scan-finalize scope=%s details=%d/%d waited=%.1f prepared=%.1f", job["scope"],
                 sum(bool(got["fields"]) for got in details.values()), len(details),
                 max(0, job["updated"] - job.get("raw_done_at", job["updated"])),
                 max(0, time.time() - job["updated"]))
    except jobs.LostLease:
        pass
    except Exception as exc:
        log.warning("Scan job failed (%s)", type(exc).__name__)
        try:
            refund(jobs.fail(job_id, token))
        except jobs.LostLease:
            pass
    finally:
        stop.set()
        monitor.join(timeout=1)


def maintenance(prune=True, prune_workers=True):
    seq_before = jobs.read_signal_seq()
    snapshot = jobs._job_store.get(jobs.ROOT) or {}
    mutated = False
    for job in snapshot.values():
        try:
            if job["status"] not in jobs.TERMINAL:
                # An interrupted admission/finalization must not clog the queue.
                limit = 60 if job["status"] == "admitting" else 3600
                if time.time() - job.get("updated", job["created"]) > limit:
                    if job["status"] == "admitting":
                        receipt = plans.job_receipt(job.get("uid"), job["id"])
                        guest = storage.store.get(job["guest_receipt_path"]) if job.get("guest_receipt_path") else None
                        guest_admitted = isinstance(guest, dict) and job["id"] in (guest.get("jobs") or {})
                        if receipt or guest_admitted:
                            job = jobs.admit(job["id"], (receipt or {}).get("source"))
                        else:
                            job = jobs.expire(job["id"], limit=limit, admitting=True)
                    else:
                        # Free the expired slot even if its separate billing
                        # receipt cannot currently be read. Refund retries are
                        # isolated below and remain idempotent.
                        job = jobs.expire(job["id"], limit=limit)
                    mutated = True
            was_refund_done = bool(job.get("refund_done"))
            refund(job)
            if not was_refund_done and job.get("status") in ("failed", "cancelled"):
                mutated = True
        except Exception as exc:
            # A damaged result or transient history/refund write for one job
            # must not block every other scan from being reclaimed or run.
            log.warning("Could not maintain one scan job (%s)", type(exc).__name__)
    if prune:
        try:
            jobs.prune()
            mutated = True
        except Exception as exc:
            log.warning("Could not prune scan jobs (%s)", type(exc).__name__)
    if not mutated and snapshot is not None:
        jobs.sync_from_snapshot(snapshot, seq_before)
    if prune_workers:
        try:
            scan_workers.prune()
        except Exception as exc:
            # Presence is operator telemetry. A transient cleanup failure must not
            # prevent the scan coordinator from maintaining or running jobs.
            log.warning("Could not prune scan-worker presence (%s)", type(exc).__name__)


def ensure_started():
    global _thread, _maintenance_thread
    with _lock:
        if not _maintenance_thread or not _maintenance_thread.is_alive():
            def maintenance_loop():
                last_worker_prune = 0.0
                last_reconcile = 0.0
                while jobs.available():
                    try:
                        now = time.time()
                        should_maint, prune_due = jobs.pending_maintenance(now)
                        due_reconcile = (now - last_reconcile) >= 900
                        due_worker_prune = (now - last_worker_prune) >= 900
                        if should_maint or due_reconcile:
                            maintenance(prune=prune_due or due_reconcile, prune_workers=due_worker_prune)
                            last_reconcile = now
                            if due_worker_prune:
                                last_worker_prune = now
                        elif due_worker_prune:
                            try:
                                scan_workers.prune()
                            except Exception as exc:
                                log.warning("Could not prune scan-worker presence (%s)", type(exc).__name__)
                            last_worker_prune = now
                    except Exception as exc:
                        log.warning("Could not read scan-job maintenance state (%s)", type(exc).__name__)
                    time.sleep(300)

            # Keep stale admissions/refund retries moving while the sole
            # Render executor spends a long time on a scan or finalization.
            _maintenance_thread = threading.Thread(
                target=maintenance_loop, daemon=True, name="scan-job-maintenance")
            _maintenance_thread.start()
        if _thread and _thread.is_alive():
            return

        def loop():
            while jobs.available():
                idle = False
                _wake.clear()
                try:
                    drop_finished_code_checks()
                    if not jobs.pending_dispatch():
                        idle = True
                    else:
                        from app import _full_slots
                        if _full_slots.acquire(blocking=False):
                            try:
                                job = jobs.claim("render")
                                if job:
                                    execute(job)
                                    job = None
                                    continue
                            finally:
                                _full_slots.release()
                except Exception as exc:
                    log.warning("Scan coordinator retry (%s)", type(exc).__name__)
                _wake.wait(15 if idle else 2)

        _thread = threading.Thread(target=loop, daemon=True, name="scan-job-coordinator")
        _thread.start()
