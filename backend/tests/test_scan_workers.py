"""Worker presence and private-operator API regressions."""
import secrets
import threading

import pytest

import app as api
import config
from core import plans, scan_jobs as jobs, scan_workers as workers, store as storage
from services import scan_engine, scan_job_runner


@pytest.fixture
def setup(monkeypatch):
    memory = storage._MemoryStore()
    monkeypatch.setattr(storage, "store", memory)
    monkeypatch.setattr(jobs, "_job_store", memory)
    monkeypatch.setattr(plans, "store", memory)
    monkeypatch.setattr(config, "IS_PRODUCTION", False)
    monkeypatch.setattr(config, "DEV_TEST_ACCOUNT", True)
    monkeypatch.setattr(config, "SCAN_OFFLOAD_ENABLED", True)
    monkeypatch.setattr(config, "SCAN_WORKER_TOKEN", secrets.token_hex(32))
    monkeypatch.setattr(config, "SCAN_WORKER_STATUS_TOKEN", secrets.token_hex(32))
    monkeypatch.setattr(config, "SCAN_WORKER_OPERATOR_EMAIL", "owner@example.test")
    monkeypatch.setattr(config, "SCAN_WORKER_LAUNCHER_URL", "https://script.google.com/macros/s/private/exec")
    monkeypatch.setattr(config, "SCAN_WORKER_FRESH_SECONDS", 30)
    monkeypatch.setattr(config, "SCAN_WORKER_OFFLINE_SECONDS", 180)
    monkeypatch.setattr(config, "SCAN_WORKER_RETENTION_SECONDS", 3600)
    monkeypatch.setattr(config, "SCAN_JOB_LIMIT", 2)
    monkeypatch.setattr(config, "SCAN_LEASE_SECONDS", 30)
    monkeypatch.setattr(config, "SCAN_WORKER_WAIT_SECONDS", 20)
    monkeypatch.setattr(config, "RATE_LIMIT_ENABLED", False)
    monkeypatch.setattr(config, "CACHE_ENABLED", False)
    monkeypatch.setattr(scan_engine, "catalogue", lambda *a, **k: [])
    monkeypatch.setattr(scan_engine, "fingerprint", lambda *a, **k: "a" * 64)
    monkeypatch.setattr(jobs, "engine_fingerprint", lambda *a, **k: "a" * 64)
    monkeypatch.setattr(scan_job_runner, "ensure_started", lambda: None)
    monkeypatch.setattr(api, "_full_slots", threading.BoundedSemaphore(1))
    return memory, api.create_app().test_client()


def _auth():
    return {"Authorization": "Bearer " + config.SCAN_WORKER_TOKEN}


def _claim(client, worker_id="worker-presence-123456", label="Worker 01"):
    return client.post("/api/scan-worker/claim", json={
        "worker_id": worker_id,
        "worker_label": label,
        "catalogues": {scope: "a" * 64 for scope in ("standard", "standard:deep", "full", "extended")},
        "protocol": scan_engine.PROTOCOL,
    }, headers=_auth())


def _queue():
    job_id = "a" * 32
    jobs.reserve(job_id, "fixture", "full", False, "owner", "u")
    return jobs.admit(job_id, None)


def test_idle_claim_records_liveness_with_a_stable_label(setup):
    _, client = setup
    response = _claim(client)
    assert response.status_code == 200
    assert response.json["job"] is None
    assert response.json["presence_recorded"] is True
    status = workers.status()
    assert status["workers"] == [{
        "label": "Worker 01", "state": "idle", "available": True,
        "last_seen_at": status["workers"][0]["last_seen_at"], "age_seconds": 0,
        "duplicate": False, "compatible": True,
        "compatible_scopes": {scope: True for scope in ("standard", "standard_deep", "full", "extended")},
    }]


def test_worker_status_tracks_busy_recovery_stop_and_staleness(setup):
    memory, client = setup
    _queue()
    assigned = _claim(client).json["job"]
    assert workers.status()["workers"][0]["state"] == "busy"

    response = client.post("/api/scan-worker/heartbeat", json={
        "job_id": assigned["id"], "lease_token": assigned["token"],
    }, headers=_auth())
    assert response.status_code == 200
    assert workers.status()["workers"][0]["state"] == "busy"

    response = client.post("/api/scan-worker/release", json={
        "job_id": assigned["id"], "lease_token": assigned["token"],
    }, headers=_auth())
    assert response.status_code == 200
    assert workers.status()["workers"][0]["state"] == "recovering"
    # Render takes the released job, so the worker's next poll is truly idle.
    assert jobs.claim("render") is not None
    assert _claim(client).json["job"] is None
    assert workers.status()["workers"][0]["state"] == "idle"

    records = memory.get(workers.ROOT)
    records["worker-presence-123456"]["last_seen_at"] -= 200
    memory.set(workers.ROOT, records)
    assert workers.status()["workers"][0]["state"] == "offline"

    response = client.post("/api/scan-worker/stopped", json={
        "worker_id": "worker-presence-123456",
    }, headers=_auth())
    assert response.status_code == 200
    assert workers.status()["workers"][0]["state"] == "stopped"


def test_status_token_is_distinct_and_never_returns_job_or_instance_data(setup):
    _, client = setup
    _claim(client)
    assert client.get("/api/operator/scan-workers").status_code == 401
    assert client.get("/api/operator/scan-workers", headers=_auth()).status_code == 401
    response = client.get("/api/operator/scan-workers", headers={
        "Authorization": "Bearer " + config.SCAN_WORKER_STATUS_TOKEN,
    })
    assert response.status_code == 200
    worker = response.json["workers"][0]
    assert set(worker) == {"label", "state", "available", "last_seen_at", "age_seconds", "duplicate", "compatible", "compatible_scopes"}
    assert "job" not in response.json
    assert config.SCAN_WORKER_TOKEN not in response.get_data(as_text=True)


def test_status_endpoint_explains_when_its_separate_token_is_not_configured(setup, monkeypatch):
    _, client = setup
    monkeypatch.setattr(config, "SCAN_WORKER_STATUS_TOKEN", "")
    response = client.get("/api/operator/scan-workers", headers={
        "Authorization": "Bearer any-value",
    })
    assert response.status_code == 503
    assert response.json["code"] == "worker_status_unconfigured"


def test_owner_console_requires_the_configured_firebase_email(setup, monkeypatch):
    _, client = setup
    _claim(client)
    monkeypatch.setattr(api, "_signed_in_user", lambda: {"sub": "other", "email": "other@example.test"})
    assert client.get("/api/operator/worker-console").status_code == 403
    monkeypatch.setattr(api, "_signed_in_user", lambda: {"sub": "owner", "email": "owner@example.test"})
    response = client.get("/api/operator/worker-console")
    assert response.status_code == 200
    assert response.json["launcher_url"] == config.SCAN_WORKER_LAUNCHER_URL
    assert "email" not in response.json


def test_owner_console_explains_missing_owner_configuration(setup, monkeypatch):
    _, client = setup
    monkeypatch.setattr(config, "SCAN_WORKER_OPERATOR_EMAIL", "")
    monkeypatch.setattr(api, "_signed_in_user", lambda: {"sub": "owner", "email": "owner@example.test"})
    response = client.get("/api/operator/worker-console")
    assert response.status_code == 503
    assert response.json["code"] == "worker_console_unconfigured"


def test_presence_write_failure_cannot_abandon_a_claim(setup, monkeypatch):
    _, client = setup
    _queue()
    monkeypatch.setattr(workers, "seen_claim", lambda *args: (_ for _ in ()).throw(OSError("unavailable")))
    response = _claim(client)
    assert response.status_code == 200
    assert response.json["job"]["id"] == "a" * 32
    assert response.json["presence_recorded"] is False


def test_prune_removes_long_stale_records(setup):
    memory, client = setup
    _claim(client)
    records = memory.get(workers.ROOT)
    records["worker-presence-123456"]["last_seen_at"] -= 3601
    memory.set(workers.ROOT, records)
    workers.prune()
    assert memory.get(workers.ROOT) == {}


def test_rtdb_heartbeat_updates_only_its_own_record(setup, monkeypatch):
    memory, _ = setup
    calls = []
    class ChildStore:
        backend = "rtdb"
        def transaction(self, path, fn):
            calls.append(path)
            return memory.transaction(path, fn)
    monkeypatch.setattr(storage, "store", ChildStore())
    worker_id = "worker-targeted-123456"
    workers.seen_claim(worker_id, "Worker 01", None, {"full": "a" * 64})
    workers.seen_busy(worker_id)
    workers.stopped(worker_id)
    assert calls == [f"{workers.ROOT}/{worker_id}"] * 3
    record = memory.get(calls[0])
    assert record["state"] == "stopped"
    assert record["label"] == "Worker 01"
    assert record["catalogues"] == {"full": "a" * 64}


def test_idle_renewals_preserve_freshness_and_refresh_metadata(setup, monkeypatch):
    memory, _ = setup
    calls = []
    clock = [1000.0]
    workers._idle_cache.clear()
    monkeypatch.setattr(config, "SCAN_WORKER_FRESH_SECONDS", 30)
    monkeypatch.setattr(workers.time, "time", lambda: clock[0])

    class ChildStore:
        backend = "rtdb"

        def transaction(self, path, fn):
            calls.append(("transaction", path))
            return memory.transaction(path, fn)

        def set(self, path, value):
            calls.append(("set", path))
            parent, field = path.rsplit("/", 1)
            memory.transaction(parent, lambda record: {**record, field: value})

    monkeypatch.setattr(storage, "store", ChildStore())
    worker_id = "worker-idle-renew-123456"
    path = f"{workers.ROOT}/{worker_id}"
    versions = {"full": "a" * 64}
    for elapsed in range(61):
        clock[0] = 1000.0 + elapsed
        workers.seen_claim(worker_id, "Worker 01", None, versions)
        record = memory.get(path)
        assert workers._state(record, clock[0])[0] == "idle"
        assert record["catalogues"] == versions
    assert [method for method, _ in calls] == ["transaction"] + ["set"] * 3 + ["transaction"]
    assert all(p == path + "/last_seen_at" for method, p in calls if method == "set")

    # Changed catalogue metadata and state transitions must bypass throttling.
    clock[0] += 1
    workers.seen_claim(worker_id, "Worker 02", None, {"full": "b" * 64})
    assert memory.get(path)["label"] == "Worker 02"
    workers.seen_busy(worker_id)
    assert memory.get(path)["state"] == "busy"
    workers.seen_claim(worker_id, "Worker 02", None, {"full": "b" * 64})
    assert memory.get(path)["state"] == "idle"


def test_failed_idle_renewal_is_retried_without_advancing_cache(setup, monkeypatch):
    memory, _ = setup
    workers._idle_cache.clear()
    monkeypatch.setattr(config, "SCAN_WORKER_FRESH_SECONDS", 30)
    clock = [1000.0]
    monkeypatch.setattr(workers.time, "time", lambda: clock[0])

    class ChildStore:
        backend = "rtdb"

        def transaction(self, path, fn):
            return memory.transaction(path, fn)

        def set(self, path, value):
            raise OSError("unavailable")

    child = ChildStore()
    monkeypatch.setattr(storage, "store", child)
    worker_id = "worker-idle-retry-123456"
    workers.seen_claim(worker_id, "Worker 01", None, {})
    clock[0] += 15
    for _ in range(2):
        with pytest.raises(OSError):
            workers.seen_claim(worker_id, "Worker 01", None, {})
    assert workers._idle_cache[(id(child), worker_id)][2] == 1000.0


def test_long_poll_wakes_for_new_scan_and_releases_slot(setup, monkeypatch):
    _, client = setup
    from services import scan_job_api
    jobs.claim("render")  # Clear the initially unknown dispatch signal.
    clock = [0.0]
    monkeypatch.setattr(scan_job_api.time, "monotonic", lambda: clock[0])
    def tick(seen, seconds):
        assert 0 < seconds <= 1
        clock[0] += 0.5
        _queue()
        return seen + 1
    monkeypatch.setattr(scan_job_api.worker_tasks, "wait", tick)
    payload = {"worker_id": "worker-longpoll-123456", "worker_label": "Worker 01",
               "catalogues": {"full": "a" * 64}, "protocol": scan_engine.PROTOCOL,
               "wait_seconds": 10}
    response = client.post("/api/scan-worker/claim", json=payload, headers=_auth())
    assert response.status_code == 200
    assert response.json["job"]["id"] == "a" * 32
    assert clock[0] == 0.5
    assert scan_job_api._worker_wait_slots._value == 4


@pytest.mark.parametrize("wait", [-1, 11, True, "10", None])
def test_long_poll_rejects_invalid_wait(setup, wait):
    _, client = setup
    response = client.post("/api/scan-worker/claim", json={
        "worker_id": "worker-longpoll-123456", "catalogues": {},
        "protocol": scan_engine.PROTOCOL, "wait_seconds": wait}, headers=_auth())
    assert response.status_code == 422
