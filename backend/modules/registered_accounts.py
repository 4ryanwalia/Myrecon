"""Bounded process adapter for optional Holehe + native MyRecon registration signals.

No email is placed in argv, stored or logged. The separately installed GPL
runtime is pinned and runs in an isolated subprocess; its implementation is not
copied into this repository.
"""
import json
from pathlib import Path
import subprocess
import sys
import time

from core.worker_memory import optional_work
from modules import runtime_diag
from modules.email_native_checks import NATIVE_SERVICE_IDS, SERVICES as NATIVE_SERVICES, scan_native_checks
from modules.selected_email_checks import SERVICES as SELECTED_SERVICES

CATALOG_PATH = Path(__file__).resolve().parents[1] / "data" / "email-account-services.json"
CATALOG = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
HOLEHE_SERVICES = tuple(CATALOG["services"])
WORKER_SERVICES = tuple(HOLEHE_SERVICES) + tuple(SELECTED_SERVICES)

_NATIVE_BY_ID = {svc["id"]: dict(svc) for svc in NATIVE_SERVICES}
_HOLEHE_IDS = {svc["id"] for svc in HOLEHE_SERVICES}
CATALOG["services"] = (
    [dict(_NATIVE_BY_ID[svc["id"]]) if svc["id"] in _NATIVE_BY_ID else dict(svc) for svc in HOLEHE_SERVICES]
    + [dict(svc) for svc in SELECTED_SERVICES]
    + [dict(svc) for svc in NATIVE_SERVICES if svc["id"] not in _HOLEHE_IDS]
)

_STATES = {"found", "no_signal", "unavailable", "rate_limited", "skipped", "timeout"}
WORKER_TIMEOUT_SECONDS = 52


def result(rows, status="ok"):
    counts = {state: sum(r["status"] == state for r in rows) for state in
              ("found", "no_signal", "unavailable", "rate_limited", "skipped", "timeout")}
    checked = counts["found"] + counts["no_signal"]
    attempted = len(rows) - counts["skipped"]
    if status == "ok":
        status = "ok" if checked == attempted else "partial" if checked else "unavailable"
    return {"status": status, "engine": "Holehe + MyRecon native & selected checks", "source": CATALOG["source"],
            "revision": CATALOG["revision"], "catalogue_count": len(rows),
            "checked": checked, "attempted": attempted, "found": counts["found"],
            "partial": checked < attempted, "counts": counts, "services": rows}


def baseline(status="unavailable"):
    return [{"service": r["name"], "id": r["id"], "domain": r["domain"],
             "method": r["method"], "status": status if r["enabled"] else "skipped",
             "engine": r.get("engine", "Holehe"),
             "reason": "Registration check unavailable" if r["enabled"] else r["skip_reason"]}
            for r in CATALOG["services"]]


def _validated_rows(rows):
    if not isinstance(rows, list):
        return None
    if len(rows) == len(WORKER_SERVICES):
        expected_list = WORKER_SERVICES
    elif len(rows) == len(CATALOG["services"]):
        expected_list = CATALOG["services"]
    else:
        return None
    by_id = {}
    for row, expected in zip(rows, expected_list):
        if (not isinstance(row, dict) or row.get("id") != expected["id"]
                or row.get("status") not in _STATES or not isinstance(row.get("reason"), str)):
            return None
        by_id[expected["id"]] = {
            "service": expected["name"], "id": expected["id"],
            "domain": expected["domain"], "method": expected["method"],
            "engine": expected.get("engine", "Holehe"),
            "status": row["status"], "reason": row["reason"],
        }
    return by_id


def _validated_native(rows):
    if not isinstance(rows, list):
        return {}
    by_id = {}
    for row in rows:
        if (isinstance(row, dict) and row.get("id") in _NATIVE_BY_ID
                and row.get("status") in _STATES and isinstance(row.get("reason"), str)):
            expected = _NATIVE_BY_ID[row["id"]]
            by_id[expected["id"]] = {
                "service": expected["name"], "id": expected["id"],
                "domain": expected["domain"], "method": expected["method"],
                "engine": expected.get("engine", "MyRecon native checks"),
                "status": row["status"], "reason": row["reason"],
            }
    return by_id


def _log_diag(start, t_native, t_total, native_by_id, worker_by_id, worker_timed_out):
    """One stderr line per scan: phase times, timeouts and container resources.

    Carries no email address and no provider text, only counts and numbers.
    """
    try:
        def timeouts(rows):
            return sum(r.get("status") == "timeout" for r in (rows or {}).values())
        end = runtime_diag.snapshot()
        line = {
            "native_s": round(t_native, 1), "total_s": round(t_total, 1),
            "native_timeouts": timeouts(native_by_id), "worker_timeouts": timeouts(worker_by_id),
            "worker_killed": worker_timed_out,
            "start": {k: start.get(k) for k in ("mem_mb", "nr_throttled", "throttled_s", "cpu_usage_s", "load")},
            "end": end,
        }
        print("email-checks-diag " + json.dumps(line, separators=(",", ":")), file=sys.stderr, flush=True)
    except Exception:
        pass


def scan_registered_accounts(email: str) -> dict:
    with optional_work() as admitted:
        if not admitted:
            return result(baseline(), "busy")
        return _run_checks(email)


def _run_checks(email):
    try:
        interrupted = False
        timed_out = False
        native_failed = False
        native_by_id = {}

        # Native checks first, then the Holehe worker. Run side by side, the
        # worker's interpreter start-up and module imports starved the native
        # TLS handshakes of CPU on Render's free plan, so up to 45 of them ran
        # out of time. Natives finish in ~3 s on an idle core (20 s cap).
        t0 = time.monotonic()
        try:
            diag_start = runtime_diag.snapshot()
        except Exception:
            diag_start = {}
        try:
            native_by_id = _validated_native(scan_native_checks(email))
        except Exception:
            native_failed = True
            native_by_id = {}
        t_native = time.monotonic() - t0
        try:
            proc = subprocess.run([sys.executable, str(Path(__file__).with_name("holehe_worker.py"))],
                                  input=json.dumps({"email": email}), text=True,
                                  stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                  timeout=WORKER_TIMEOUT_SECONDS, check=False)
            output = proc.stdout
            interrupted = proc.returncode != 0
        except subprocess.TimeoutExpired as exc:
            output = exc.stdout or ""
            interrupted = True
            timed_out = True

        if isinstance(output, bytes):
            output = output.decode("utf-8", errors="replace")
        # Recover the latest complete checkpoint, even if termination cut off
        # the last line. Never discard already answered services on timeout.
        data = None
        for line in reversed(output.splitlines()):
            try:
                candidate = json.loads(line)
                if isinstance(candidate, dict) and isinstance(candidate.get("services"), list):
                    data = candidate
                    break
            except ValueError:
                continue

        worker_by_id = _validated_rows(data.get("services")) if isinstance(data, dict) else None
        if worker_by_id is None and not native_by_id:
            _log_diag(diag_start, t_native, time.monotonic() - t0, native_by_id, worker_by_id, timed_out)
            return result(baseline("timeout" if timed_out else "unavailable"), "unavailable")

        fallback_status = "timeout" if timed_out else "unavailable"
        clean = []
        for expected in CATALOG["services"]:
            sid = expected["id"]
            if sid in NATIVE_SERVICE_IDS and sid in native_by_id:
                clean.append(native_by_id[sid])
            elif worker_by_id is not None and sid in worker_by_id:
                clean.append(worker_by_id[sid])
            else:
                clean.append({
                    "service": expected["name"], "id": sid,
                    "domain": expected["domain"], "method": expected["method"],
                    "engine": expected.get("engine", "Holehe"),
                    "status": fallback_status if expected["enabled"] else "skipped",
                    "reason": "Registration check unavailable" if expected["enabled"] else expected["skip_reason"],
                })

        # The worker returns only the fixed public service schema, never
        # recovery phone numbers, names, email fragments or provider bodies.
        worker_clean = worker_by_id is not None and data.get("status", "ok") == "ok" and not interrupted
        any_answered = any(r["status"] in ("found", "no_signal") for r in clean)
        final_status = "ok" if (worker_clean and not native_failed) else ("partial" if any_answered else "unavailable")
        _log_diag(diag_start, t_native, time.monotonic() - t0, native_by_id, worker_by_id, timed_out)
        return result(clean, final_status)
    except (subprocess.TimeoutExpired, OSError, ValueError, TypeError):
        return result(baseline("timeout"), "unavailable")
