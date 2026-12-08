"""The native checks get one retry pass for checks that got no answer.

On Render's free plan the first concurrent pass could run out of time on TLS
handshakes alone, so up to 45 checks showed "could not check". The retry must
only repeat checks that never answered, and never run past the total budget.
"""
import time

import trio

from modules import email_native_checks as native


def _setup(monkeypatch, behaviours, per_service=0.2, retry_timeout=0.5):
    """behaviours: id -> list of per-call actions ("hang" or a raw dict)."""
    calls = {sid: 0 for sid in behaviours}
    services = [s for s in native.SERVICES if s["id"] in behaviours]
    assert len(services) == len(behaviours)
    for s in services:
        s_copy = dict(s, enabled=True)
        services[services.index(s)] = s_copy
    monkeypatch.setattr(native, "SERVICES", services)
    monkeypatch.setattr(native, "PER_SERVICE_TIMEOUT", per_service)
    monkeypatch.setattr(native, "RETRY_SERVICE_TIMEOUT", retry_timeout)
    monkeypatch.setattr(native, "RETRY_MIN_SECONDS", 0.3)

    def make(sid):
        async def runner(email, client, dns_cache):
            action = behaviours[sid][min(calls[sid], len(behaviours[sid]) - 1)]
            calls[sid] += 1
            if action == "hang":
                await trio.sleep(60)
            return action
        return runner

    runners = dict(native._RUNNERS)
    for sid in behaviours:
        runners[sid] = make(sid)
    monkeypatch.setattr(native, "_RUNNERS", runners)
    return calls


def _status(rows, sid):
    return next(r for r in rows if r["id"] == sid)["status"]


def test_a_check_that_timed_out_is_retried_and_its_answer_kept(monkeypatch):
    calls = _setup(monkeypatch, {
        "adobe": ["hang", {"exists": True}],
        "canva": [{"exists": False}],
    })
    rows = native.scan_native_checks("x@example.com", budget_seconds=5.0)
    assert _status(rows, "adobe") == "found"
    assert _status(rows, "canva") == "no_signal"
    assert calls == {"adobe": 2, "canva": 1}  # an answered check is never asked twice


def test_a_check_that_hangs_twice_stays_timeout(monkeypatch):
    calls = _setup(monkeypatch, {"adobe": ["hang", "hang"]})
    rows = native.scan_native_checks("x@example.com", budget_seconds=5.0)
    assert _status(rows, "adobe") == "timeout"
    assert calls["adobe"] == 2


def test_no_retry_when_the_budget_is_spent(monkeypatch):
    calls = _setup(monkeypatch, {"adobe": ["hang", {"exists": True}]}, per_service=0.8)
    rows = native.scan_native_checks("x@example.com", budget_seconds=1.0)
    assert _status(rows, "adobe") == "timeout"
    assert calls["adobe"] == 1


def test_the_retry_never_runs_past_the_total_budget(monkeypatch):
    _setup(monkeypatch, {"adobe": ["hang", "hang"]}, per_service=0.2, retry_timeout=30.0)
    t = time.monotonic()
    native.scan_native_checks("x@example.com", budget_seconds=1.5)
    assert time.monotonic() - t < 2.5
