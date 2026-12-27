"""Several jobs per Colab worker, email checks on a worker, and every way back to Render."""
import json
import subprocess
import sys
import threading
import time
import zipfile
from importlib.util import find_spec
from pathlib import Path

import pytest

import config
from core import scan_jobs as jobs, scan_workers, worker_tasks
from modules import registered_accounts as accounts
from services import scan_engine, scan_job_api
from tests.test_scan_jobs import queued, setup, versions  # noqa: F401 - shared fixture
from tools import colab_worker

WORKER = "worker-concurrency-1234"
VERSION = "c" * 64
ROOT = Path(__file__).resolve().parents[1]


# conftest replaces this for every test so nothing reaches real services.
check_accounts = accounts.scan_registered_accounts


def room(scan_free=1, task_free=0, worker=WORKER, kinds=None):
    worker_tasks.note_worker(worker, versions(), scan_free, kinds or {}, task_free)


def poll(client, **extra):
    return client.post("/api/scan-worker/claim", json={
        "worker_id": WORKER, "worker_label": "Worker 01", "catalogues": versions(),
        "protocol": scan_engine.PROTOCOL, "wait_seconds": 0, **extra},
        headers={"Authorization": "Bearer " + config.SCAN_WORKER_TOKEN})


def answer(checked=1.0):
    enabled = [row["id"] for row in accounts.CATALOG["services"] if row["enabled"]]
    good = set(enabled[:int(len(enabled) * checked)])
    return {"status": "ok" if checked == 1 else "partial", "services": [
        {"id": row["id"], "reason": "fixture",
         "status": "no_signal" if row["id"] in good else "unavailable"}
        for row in accounts.CATALOG["services"]]}


# ── Scans ────────────────────────────────────────────────────────

def test_one_worker_holds_two_scans_but_an_old_notebook_holds_one(setup, monkeypatch):
    monkeypatch.setattr(config, "SCAN_JOB_LIMIT", 8)
    for letter in "abc":
        queued(letter * 32)
    assert jobs.claim("colab:new", versions(), 2)["id"] == "a" * 32
    assert jobs.claim("colab:new", versions(), 2)["id"] == "b" * 32
    assert jobs.claim("colab:new", versions(), 2) is None
    assert jobs.claim("colab:old", versions())["id"] == "c" * 32
    assert jobs.running("colab:new") == 2


def test_long_scans_leave_a_slot_for_short_ones_but_not_for_ever(setup, monkeypatch):
    monkeypatch.setattr(config, "SCAN_JOB_LIMIT", 8)
    queued("a" * 32, "extended", "one")
    queued("b" * 32, "extended", "two")
    jobs._job_store.transaction(jobs.ROOT, lambda c: {k: {**v, "owner": k} for k, v in c.items()})
    queued("c" * 32, "standard", "three")
    assert jobs.claim("colab:x", versions(), 2)["scope"] == "extended"
    assert jobs.claim("colab:x", versions(), 2)["scope"] == "standard"
    jobs.fail("c" * 32)
    assert jobs.claim("colab:x", versions(), 2) is None
    jobs._job_store.transaction(jobs.ROOT, lambda c: {
        **c, "b" * 32: {**c["b" * 32], "updated": time.time() - 61}})
    assert jobs.claim("colab:x", versions(), 2)["id"] == "b" * 32


def test_render_does_not_take_an_extended_scan_held_back_for_a_worker(setup, monkeypatch):
    monkeypatch.setattr(config, "SCAN_JOB_LIMIT", 8)
    queued("a" * 32, "extended", "one")
    jobs.claim("colab:x", versions(), 2)
    queued("b" * 32, "extended", "two")

    def queued_for(seconds):
        jobs._job_store.transaction(jobs.ROOT, lambda c: {
            **c, "b" * 32: {**c["b" * 32], "updated": time.time() - seconds}})

    room(scan_free=1)
    queued_for(25)
    assert jobs.claim("colab:x", versions(), 2) is None
    assert jobs.claim("render") is None
    queued_for(61)
    assert jobs.claim("render") is None
    assert jobs.claim("colab:x", versions(), 2)["id"] == "b" * 32


def test_render_leaves_a_scan_for_a_busy_worker_with_a_free_slot(setup):
    queued()
    room(scan_free=1)
    assert jobs.claim("render") is None
    room(scan_free=0)
    assert jobs.claim("render") is None  # full, but a slot frees up shortly
    jobs._job_store.transaction(jobs.ROOT, lambda c: {
        k: {**v, "updated": time.time() - 31} for k, v in c.items()})
    assert jobs.claim("render")["executor"] == "render"


@pytest.mark.parametrize("age", [None, 31])
def test_render_starts_at_once_when_no_worker_is_alive(setup, age):
    queued()
    if age:
        room()
        worker_tasks._workers[WORKER]["seen"] -= age
    assert jobs.claim("render")["executor"] == "render"


def test_render_never_waits_for_a_worker_on_another_scanner_revision(setup):
    queued()
    worker_tasks.note_worker(WORKER, {"full": "another"}, 2, {}, 0)
    assert jobs.claim("render")["executor"] == "render"


def test_endpoint_hands_out_up_to_the_reported_slots(setup, monkeypatch):
    monkeypatch.setattr(config, "SCAN_JOB_LIMIT", 8)
    _, client = setup
    for letter in "abc":
        queued(letter * 32)
    got = [poll(client, slots=2, accept=["scan"]).json["job"] for _ in range(3)]
    assert [bool(job) for job in got] == [True, True, False]
    assert poll(client, slots=2, accept=[]).json["job"] is None
    assert scan_workers.status()["workers"][0]["state"] == "busy"


@pytest.mark.parametrize("bad", [{"slots": 0}, {"slots": 9}, {"slots": True}, {"slots": "2"},
                                 {"task_free": -1}, {"task_free": 9}, {"accept": "scan"}, {"accept": [1]}])
def test_invalid_capacity_is_refused(setup, bad):
    assert poll(setup[1], **bad).status_code == 422


def test_many_heartbeats_do_not_each_write_to_the_database(setup, monkeypatch):
    from core import store as storage
    memory, _ = setup
    writes = []

    class ChildStore:
        backend = "rtdb"

        def transaction(self, path, fn):
            writes.append(path)
            return memory.transaction(path, fn)

    monkeypatch.setattr(storage, "store", ChildStore())
    scan_workers._busy_cache.clear()
    for _ in range(5):
        scan_workers.seen_busy(WORKER)
    assert len(writes) == 1
    scan_workers.seen_recovering(WORKER)
    scan_workers.seen_busy(WORKER)
    assert len(writes) == 3
    # A half-full worker polls every two seconds; only news is written.
    for _ in range(5):
        scan_workers.seen_claim(WORKER, "Worker 01", True, versions())
        scan_workers.seen_busy(WORKER)
    assert len(writes) == 4
    scan_workers.seen_claim(WORKER, "Worker 01", None, versions())
    scan_workers.seen_claim(WORKER, "Worker 01", True, versions())
    assert len(writes) == 6


def test_a_silent_worker_loses_its_scan_sooner_than_render_does(setup, monkeypatch):
    monkeypatch.setattr(config, "SCAN_LEASE_SECONDS", 90)
    monkeypatch.setattr(config, "SCAN_JOB_LIMIT", 8)
    queued("a" * 32)
    lost = jobs.claim("colab:gone", versions())
    left = lambda job: jobs.get(job["id"])["expires"] - time.time()  # noqa: E731
    assert 40 < left(lost) <= 45
    jobs.heartbeat(lost["id"], lost["token"])
    assert 40 < left(lost) <= 45
    jobs._job_store.transaction(jobs.ROOT, lambda c: {
        k: {**v, "expires": time.time() - 1, "updated": time.time() - 46} for k, v in c.items()})
    again = jobs.claim("render")
    assert again["id"] == lost["id"] and 80 < left(again) <= 90
    with pytest.raises(jobs.LostLease):
        jobs.heartbeat(lost["id"], lost["token"])


# ── Email account checks ─────────────────────────────────────────

def test_email_check_runs_on_a_worker_and_is_rebuilt_here(setup):
    _, client = setup
    kinds = {"email_accounts": accounts.fingerprint()}
    room(task_free=1, kinds=kinds)
    out = {}
    caller = threading.Thread(target=lambda: out.update(check_accounts("a@example.com")))
    caller.start()
    task = poll(client, accept=["scan"], task_free=1, tasks=kinds, wait_seconds=5).json["task"]
    assert task["payload"] == {"email": "a@example.com"}
    done = client.post("/api/scan-worker/task-done", json={
        "task_id": task["id"], "lease_token": task["token"], "result": answer()},
        headers={"Authorization": "Bearer " + config.SCAN_WORKER_TOKEN})
    caller.join(5)
    assert done.json["accepted"] is True
    assert out["ran_on"] == "worker" and out["status"] == "ok"
    assert out["catalogue_count"] == len(accounts.CATALOG["services"])
    assert all(row["status"] == "skipped" for row, spec in zip(out["services"], accounts.CATALOG["services"])
               if not spec["enabled"])
    assert not worker_tasks._tasks
    assert "a@example.com" not in json.dumps(setup[0]._data)


@pytest.mark.parametrize("reply", [None, {}, {"status": "ok", "services": []}, answer(0.6),
                                   {**answer(), "status": "unavailable"}])
def test_an_unusable_worker_answer_is_checked_again_here(setup, monkeypatch, reply):
    monkeypatch.setattr(accounts, "_remote", lambda email: (reply, True))
    monkeypatch.setattr(accounts, "_run_checks", lambda email, skip: {"here": email, "skip": skip})
    # The worker may have triggered a one-time code, so it is not asked for twice.
    assert check_accounts("a@example.com") == {"here": "a@example.com", "skip": {"flipkart"}}


def test_a_mostly_complete_worker_answer_is_used(setup, monkeypatch):
    monkeypatch.setattr(accounts, "_remote", lambda email: (answer(0.8), True))
    assert check_accounts("a@example.com")["ran_on"] == "worker"


def test_one_failed_worker_check_does_not_slow_the_next_visitors(setup, monkeypatch):
    asked = []
    monkeypatch.setattr(accounts, "_remote", lambda email: asked.append(email) or (None, True))
    monkeypatch.setattr(accounts, "_run_checks", lambda email, skip=frozenset(): {"skip": set(skip)})
    assert check_accounts("a@example.com") == {"skip": {"flipkart"}}
    assert check_accounts("b@example.com") == {"skip": set()}  # checked in full, no hand-off
    assert asked == ["a@example.com"]
    monkeypatch.setattr(accounts, "_remote_paused_until", time.monotonic() - 1)
    check_accounts("c@example.com")
    assert asked == ["a@example.com", "c@example.com"]


def test_a_time_limited_check_keeps_the_answers_it_has(monkeypatch):
    given = {}

    def native(email, **options):
        given.update(options)
        return [{"id": row["id"], "status": "no_signal", "reason": "fixture"} for row in accounts.NATIVE_SERVICES]

    def slow(*args, timeout, **kwargs):
        given["timeout"] = timeout
        raise subprocess.TimeoutExpired("holehe", timeout, output="")

    monkeypatch.setattr(accounts, "scan_native_checks", native)
    monkeypatch.setattr(accounts.subprocess, "run", slow)
    got = accounts._run_checks("a@example.com", diagnostics=False, limit_seconds=20)
    assert given["budget_seconds"] == 10 and 19 < given["timeout"] <= 20
    assert got["status"] == "partial" and got["checked"] > 20
    accounts._run_checks("a@example.com", diagnostics=False)
    assert given["timeout"] == accounts.WORKER_TIMEOUT_SECONDS


def test_a_check_no_worker_began_runs_in_full_here(setup, monkeypatch):
    monkeypatch.setattr(accounts, "_remote", lambda email: (None, False))
    monkeypatch.setattr(accounts, "_run_checks", lambda email: {"here": email})
    assert check_accounts("a@example.com") == {"here": "a@example.com"}


def test_a_skipped_service_is_never_contacted(monkeypatch):
    from modules import email_native_checks as native
    asked = []

    def runner(name):
        async def run(email, client, dns_cache):
            asked.append(name)
            return {"status": "no_signal", "reason": "fixture"}
        return run

    monkeypatch.setattr(native, "_RUNNERS", {key: runner(key) for key in native._RUNNERS})
    rows = {row["id"]: row for row in native.scan_native_checks("a@example.com", skip={"flipkart"})}
    assert "flipkart" not in asked and len(asked) > 10
    assert rows["flipkart"]["status"] == "unavailable"
    native.scan_native_checks("a@example.com")
    assert asked.count("flipkart") == 1


def test_a_failing_hand_off_never_breaks_the_lookup(setup, monkeypatch):
    def broken(email):
        raise OSError("unavailable")
    monkeypatch.setattr(accounts, "_remote", broken)
    monkeypatch.setattr(accounts, "_run_checks", lambda email, skip: {"here": email})
    assert check_accounts("a@example.com") == {"here": "a@example.com"}


def test_no_waiting_without_a_ready_worker():
    started = time.monotonic()
    assert worker_tasks.run("email_accounts", VERSION, {"email": "a@example.com"}) == (None, False)
    room(task_free=0, kinds={"email_accounts": VERSION})
    assert worker_tasks.run("email_accounts", VERSION, {"email": "a@example.com"}) == (None, False)
    room(task_free=1, kinds={"email_accounts": "d" * 64})
    assert worker_tasks.run("email_accounts", VERSION, {"email": "a@example.com"}) == (None, False)
    assert time.monotonic() - started < 0.5


def test_a_worker_that_dies_with_a_task_gives_way_to_render():
    room(task_free=2, kinds={"email_accounts": VERSION})
    assert worker_tasks.run("email_accounts", VERSION, {"email": "x"}, pickup_seconds=0.1) == (None, False)
    taken = {}

    def take():
        while not taken:
            taken.update(worker_tasks.claim(WORKER, {"email_accounts": VERSION}) or {})
            time.sleep(0.01)

    thief = threading.Thread(target=take)
    thief.start()
    started = time.monotonic()
    assert worker_tasks.run("email_accounts", VERSION, {"email": "x"}, total_seconds=0.5) == (None, True)
    assert time.monotonic() - started < 2
    thief.join(2)
    # The visitor has moved on, so the late answer is refused.
    assert worker_tasks.finish(taken["id"], taken["token"], answer()) is False


def test_only_the_worker_that_took_a_task_can_answer_it():
    room(task_free=1, kinds={"email_accounts": VERSION})
    out = []
    caller = threading.Thread(target=lambda: out.append(
        worker_tasks.run("email_accounts", VERSION, {"email": "x"}, total_seconds=5)))
    caller.start()
    task = None
    while task is None:
        task = worker_tasks.claim(WORKER, {"email_accounts": VERSION})
    assert worker_tasks.claim("another", {"email_accounts": VERSION}) is None
    assert worker_tasks.finish(task["id"], "wrong", {"n": 1}) is False
    assert worker_tasks.finish(task["id"], None, {"n": 1}) is False
    assert worker_tasks.finish(task["id"], task["token"], {"n": 2}) is True
    caller.join(5)
    assert out == [({"n": 2}, True)]


def test_the_off_switch_keeps_email_checks_on_render(setup, monkeypatch):
    room(task_free=1, kinds={"email_accounts": accounts.fingerprint()})
    monkeypatch.setattr(config, "SCAN_WORKER_EMAIL_CHECKS", False)
    monkeypatch.setattr(worker_tasks, "run", lambda *a, **k: pytest.fail("handed off"))
    assert scan_job_api.email_checks_on_worker("a@example.com") == (None, False)


# ── The worker itself ────────────────────────────────────────────

class Quiet:
    def close(self):
        pass


def make_worker(**kwargs):
    return colab_worker.Worker("https://myrecon.onrender.com", "test-only-token-" * 3, http=Quiet(), **kwargs)


def test_worker_runs_two_scans_and_an_email_check_at_the_same_time(monkeypatch):
    worker = make_worker(scan_slots=2, task_slots=1)
    worker.task_versions = {"email_accounts": VERSION}
    together = threading.Barrier(3, timeout=10)
    finished, polls = [], []
    work = [{"job": {"scope": "standard", "n": 1}, "task": {"id": "t", "kind": "email_accounts"}},
            {"job": {"scope": "full", "n": 2}}]

    def call(action, payload):
        if action != "claim":
            return {}
        polls.append(payload)
        if work:
            return work.pop(0)
        if len(finished) == 3:
            raise KeyboardInterrupt
        time.sleep(0.01)
        return {"job": None}

    def together_then(name):
        def run(item):
            together.wait()  # passes only when all three are running at once
            finished.append(name)
        return run

    monkeypatch.setattr(worker, "call", call)
    monkeypatch.setattr(worker, "execute", together_then("scan"))
    monkeypatch.setattr(worker, "run_task", together_then("email"))
    monkeypatch.setattr(colab_worker.time, "sleep", lambda s, real=time.sleep: real(min(s, 0.01)))
    with pytest.raises(KeyboardInterrupt):
        worker.run()
    assert sorted(finished) == ["email", "scan", "scan"]
    assert polls[0]["slots"] == 2 and polls[0]["task_free"] == 1 and polls[0]["wait_seconds"] == 10
    assert polls[1]["task_free"] == 0 and polls[1]["accept"] == ["scan"] and polls[1]["wait_seconds"] == 2


def test_stopping_the_worker_hands_running_scans_back(monkeypatch):
    worker = make_worker(scan_slots=2)
    calls, started = [], threading.Event()
    job = {"id": "a" * 32, "token": "t", "username": "fixture", "scope": "standard", "deep": False,
           "names": [], "fingerprint": scan_engine.fingerprint("standard")}

    def call(action, payload):
        calls.append(action)
        if action == "claim":
            if calls.count("claim") == 1:
                return {"job": job}
            started.wait(5)
            raise KeyboardInterrupt
        return {}

    def slow(*args):
        cancelled = args[6]
        started.set()
        while not cancelled():
            time.sleep(0.01)
            yield []

    monkeypatch.setattr(worker, "call", call)
    monkeypatch.setattr(scan_engine, "enumerate_batches", slow)
    with pytest.raises(KeyboardInterrupt):
        worker.run()
    assert "release" in calls and "complete" not in calls
    assert calls.index("release") < calls.index("stopped")


def test_a_worker_finishing_its_last_scan_stops_looking_available(monkeypatch):
    worker = make_worker(scan_slots=2)
    calls, finish = [], threading.Event()
    clock = [0.0]

    def call(action, payload):
        calls.append(action)
        if action == "claim":
            clock[0] += 61  # the session's time is up after this poll
            return {"job": {"scope": "full"}}
        finish.set()
        return {}

    def slow(job):
        assert finish.wait(5)
        calls.append("finished")

    monkeypatch.setattr(worker, "call", call)
    monkeypatch.setattr(worker, "execute", slow)
    monkeypatch.setattr(colab_worker.time, "monotonic", lambda real=time.monotonic: real() + clock[0])
    worker.run(1)
    assert calls == ["claim", "stopped", "finished", "stopped"]


def test_a_broken_scan_stops_the_worker_so_it_is_replaced(monkeypatch):
    worker = make_worker()
    monkeypatch.setattr(worker, "call", lambda action, payload:
                        {"job": {"scope": "full"}} if action == "claim" else {})

    def broken(job):
        raise colab_worker.WorkerConfigurationError("refused")

    monkeypatch.setattr(worker, "execute", broken)
    with pytest.raises(colab_worker.WorkerConfigurationError):
        worker.run()


def test_worker_never_prints_the_address_and_reports_a_failed_check(monkeypatch, capsys):
    worker = make_worker(task_slots=1)
    sent = []
    monkeypatch.setattr(worker, "call", lambda action, payload: sent.append((action, payload)) or {})

    def crash(command, **kwargs):
        assert "secret.person@example.com" not in " ".join(command)
        raise subprocess.TimeoutExpired(command, 1)

    monkeypatch.setattr(colab_worker.subprocess, "run", crash)
    worker.run_task({"id": "t", "token": "k", "kind": "email_accounts",
                     "payload": {"email": "secret.person@example.com"}})
    assert sent == [("task-done", {"task_id": "t", "lease_token": "k", "result": None})]
    captured = capsys.readouterr()
    assert "secret.person" not in captured.out + captured.err


def test_failed_setup_never_offers_email_checks(monkeypatch):
    worker = make_worker(task_slots=2)

    def refuse(*args, **kwargs):
        raise subprocess.CalledProcessError(1, "pip")

    monkeypatch.setattr(colab_worker.subprocess, "run", refuse)
    worker.enable_email_checks().join(5)
    assert worker.task_versions == {} and worker._room() == (1, 0)


def test_worker_installs_the_same_checker_revision_as_render():
    assert colab_worker.EMAIL_REQUIREMENT in (ROOT / "requirements.txt").read_text(encoding="utf-8").splitlines()


@pytest.mark.skipif(not all(find_spec(name) for name in ("holehe", "httpx", "trio")), reason="optional runtime")
def test_bundle_alone_can_run_email_checks(tmp_path):
    from tools.build_colab_bundle import build
    archive = build(tmp_path / "out")
    with zipfile.ZipFile(archive) as bundle:
        bundle.extractall(tmp_path / "runtime")
    ready = subprocess.run([sys.executable, str(tmp_path / "runtime/tools/email_task.py"), "--ready"],
                           cwd=tmp_path, capture_output=True, text=True, timeout=60)
    assert ready.stdout.strip() == accounts.fingerprint(), ready.stderr[-500:]
    refused = subprocess.run([sys.executable, str(tmp_path / "runtime/tools/email_task.py")],
                             input='{"email": "not an address"}', cwd=tmp_path,
                             capture_output=True, text=True, timeout=60)
    assert refused.returncode == 2 and refused.stdout == ""
