"""In-memory view of the live Colab workers, and one-shot tasks handed to them.

Username scans keep their own durable-lease queue in core/scan_jobs.py. This
module holds the two things that queue cannot express:

* how much spare room each worker reported on its latest poll, so Render only
  waits for a worker that can really take the job;
* short request/response tasks (today: email account checks) that a web
  request waits for and can always run itself if no worker answers in time.

Nothing here is written to Firebase, a file or a log. A task's input lives only
until its caller returns. One API process owns this state (gunicorn workers=1).
"""
import re
import secrets
import threading
import time

import config

EMAIL_ACCOUNTS = "email_accounts"
KINDS = frozenset({EMAIL_ACCOUNTS})
MAX_WAITING = 8

_VERSION = re.compile(r"^[a-f0-9]{64}$")
# One condition for every "something changed" event. Long polls and live
# streams wait on it instead of re-reading the queue on a timer.
_changed = threading.Condition(threading.RLock())
_seq = 0
_workers = {}
_tasks = {}


def seq():
    return _seq


def notify():
    global _seq
    with _changed:
        _seq += 1
        _changed.notify_all()


def wait(seen, timeout):
    """Return as soon as anything changed after `seen`, or at the timeout."""
    with _changed:
        _changed.wait_for(lambda: _seq != seen, timeout=max(0, timeout))
        return _seq


def clean_kinds(value):
    """Keep only known task kinds with a well-formed revision hash."""
    if not isinstance(value, dict):
        return {}
    return {kind: version for kind, version in value.items()
            if kind in KINDS and isinstance(version, str) and _VERSION.fullmatch(version)}


# ── Live workers ─────────────────────────────────────────────────

def note_worker(worker_id, versions, scan_free, kinds, task_free):
    with _changed:
        _workers[worker_id] = {
            "seen": time.time(), "versions": dict(versions or {}),
            "scan_free": max(0, scan_free), "kinds": dict(kinds or {}),
            "task_free": max(0, task_free),
        }
        for stale in [key for key, row in _workers.items() if time.time() - row["seen"] > 900]:
            _workers.pop(stale)


def touch(worker_id):
    """A heartbeat from a running job proves the worker is alive, not free."""
    with _changed:
        if worker_id in _workers:
            _workers[worker_id]["seen"] = time.time()


def drop(worker_id):
    with _changed:
        _workers.pop(worker_id, None)


def _live():
    now = time.time()
    return [row for row in _workers.values()
            if 0 <= now - row["seen"] <= config.SCAN_WORKER_FRESH_SECONDS]


def scan_state(key, fingerprint):
    """(a matching worker has a free scan slot, a matching worker is alive)."""
    with _changed:
        matching = [row for row in _live() if row["versions"].get(key) == fingerprint]
        return any(row["scan_free"] for row in matching), bool(matching)


def capable(kind, version):
    with _changed:
        return any(row["task_free"] and row["kinds"].get(kind) == version for row in _live())


# ── One-shot tasks ───────────────────────────────────────────────

def run(kind, version, payload, pickup_seconds=3, total_seconds=25):
    """Hand one task to a worker and wait: (answer or None, a worker took it).

    With no answer the caller does the work itself. The second value tells it
    whether a worker may already have done part of it.
    """
    task_id = secrets.token_hex(16)
    task = {"id": task_id, "kind": kind, "version": version, "payload": payload,
            "token": secrets.token_hex(24), "state": "waiting", "result": None}
    with _changed:
        if (not capable(kind, version)
                or sum(row["state"] == "waiting" for row in _tasks.values()) >= MAX_WAITING):
            return None, False
        _tasks[task_id] = task
        notify()
        try:
            started = time.monotonic()
            _changed.wait_for(lambda: task["state"] != "waiting", timeout=pickup_seconds)
            if task["state"] == "waiting":
                return None, False
            _changed.wait_for(lambda: task["state"] == "done",
                              timeout=max(0, total_seconds - (time.monotonic() - started)))
            return (task["result"] if task["state"] == "done" else None), True
        finally:
            # Forgetting the task also refuses any answer that arrives late.
            _tasks.pop(task_id, None)
            task["payload"] = task["result"] = None


def claim(worker_id, kinds):
    with _changed:
        for task in _tasks.values():
            if task["state"] == "waiting" and kinds.get(task["kind"]) == task["version"]:
                task["state"] = "running"
                if worker_id in _workers:
                    row = _workers[worker_id]
                    row["task_free"] = max(0, row["task_free"] - 1)
                notify()
                return {"id": task["id"], "kind": task["kind"], "token": task["token"],
                        "payload": dict(task["payload"])}
    return None


def finish(task_id, token, result):
    """Record an answer. False when the task is gone, unclaimed or not theirs."""
    with _changed:
        task = _tasks.get(task_id) if isinstance(task_id, str) else None
        if (task is None or task["state"] != "running" or not isinstance(token, str)
                or not secrets.compare_digest(task["token"].encode(), token.encode())):
            return False
        task["result"], task["state"] = (result if isinstance(result, dict) else None), "done"
        notify()
        return True
