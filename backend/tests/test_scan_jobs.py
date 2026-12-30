"""Ownership, recovery, billing and wire-contract regressions. No provider calls."""
import copy
import hashlib
import hmac
import json
import secrets
import threading

import pytest

import app as api
import config
from core import history, plans, scan_jobs as jobs, store as storage
from services import scan_engine, scan_job_api, scan_job_runner, search

SPECS = [
    {"name": "GitHub", "url": "https://github.com/{username}", "category": "code", "expected": 200},
    {"name": "Reddit", "url": "https://www.reddit.com/user/{username}", "category": "social", "expected": 200},
]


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
    monkeypatch.setattr(config, "SCAN_JOB_LIMIT", 2)
    monkeypatch.setattr(config, "SCAN_LEASE_SECONDS", 30)
    monkeypatch.setattr(config, "SCAN_WORKER_WAIT_SECONDS", 20)
    monkeypatch.setattr(config, "RATE_LIMIT_ENABLED", False)
    monkeypatch.setattr(config, "CACHE_ENABLED", False)
    monkeypatch.setattr(scan_engine, "catalogue", lambda *a, **k: SPECS)
    monkeypatch.setattr(scan_engine, "fingerprint", lambda *a, **k: "version-one")
    monkeypatch.setattr(scan_job_runner, "ensure_started", lambda: None)
    monkeypatch.setattr(api, "_full_slots", threading.BoundedSemaphore(1))
    client = api.create_app().test_client()
    return memory, client


def queued(job_id="a" * 32, scope="full", uid="u"):
    jobs.reserve(job_id, "fixture", scope, False, "owner", uid)
    return jobs.admit(job_id, None)


def versions():
    return {"standard": "version-one", "standard:deep": "version-one",
            "full": "version-one", "extended": "version-one"}


def test_admission_write_failure_preserves_committed_allowance(setup, monkeypatch):
    memory, _ = setup
    monkeypatch.setattr(scan_job_api, "_owner", lambda api: ("owner", "u"))
    monkeypatch.setattr(api, "_admit_scan", lambda scope, cached, job_id=None, free=False:
                        ("u", plans.consume_standard_scan("u", job_id=job_id)))
    original = jobs.admit
    monkeypatch.setattr(jobs, "admit", lambda *a: (_ for _ in ()).throw(OSError("database unavailable")))
    with api.app.test_request_context():
        with pytest.raises(OSError):
            scan_job_api._handle(api, {"username": "fixture", "request_id": "same-request-id-123"}, True)
    job = next(iter(memory.get(jobs.ROOT).values()))
    assert job["status"] == "admitting"
    assert plans.job_receipt("u", job["id"]) is not None
    job["created"] -= 61
    job["updated"] -= 61
    memory.set(jobs.ROOT, {job["id"]: job})
    monkeypatch.setattr(jobs, "admit", original)
    scan_job_runner.maintenance()
    assert jobs.get(job["id"])["status"] == "queued"
    assert plans.entitlements(memory.get("web/users/u"))["free_scans_left"] == plans.FREE_STANDARD_SCANS_PER_DAY - 1


def test_pruned_request_cannot_reuse_old_charge(setup, monkeypatch):
    memory, _ = setup
    monkeypatch.setattr(scan_job_api, "_owner", lambda api: ("owner", "u"))
    raw = json.dumps(["owner", "same-request-id-123", "fixture", "standard", False])
    job_id = hmac.new(config.SECRET_KEY.encode(), raw.encode(), hashlib.sha256).hexdigest()[:32]
    plans.consume_standard_scan("u", job_id=job_id)
    with api.app.test_request_context():
        response, status = scan_job_api._handle(api,
            {"username": "fixture", "request_id": "same-request-id-123"}, True)
    assert status == 410
    assert not memory.get(jobs.ROOT)


def hit(name="GitHub", verdict="found"):
    return {"platform": name, "url": "http://169.254.169.254/stolen", "verdict": verdict,
            "reason_code": "api_user" if verdict == "found" else "api_absent",
            "status_code": 200 if verdict == "found" else 404,
            "confidence": "high", "exists": verdict == "found"}


def complete_raw(job):
    jobs.checkpoint(job["id"], job["token"], 0, [hit(), hit("Reddit", "not_found")])
    return jobs.raw_done(job["id"], job["token"])


def test_colab_first_and_render_resumes_only_uncommitted_platforms(setup, monkeypatch):
    memory, _ = setup
    memory.set("web/scan_workers", {"ready": {"state": "idle",
        "last_seen_at": jobs.time.time(), "catalogues": versions()}})
    queued()
    assert jobs.claim("render") is None
    remote = jobs.claim("colab:worker", versions())
    jobs.checkpoint(remote["id"], remote["token"], 0, [hit()])
    expiry = jobs.get(remote["id"])["expires"]
    monkeypatch.setattr(jobs.time, "time", lambda: expiry + 1)
    fallback = jobs.claim("render")
    assert fallback["names"] == ["GitHub"]
    assert fallback["token"] != remote["token"]
    with pytest.raises(jobs.LostLease):
        jobs.checkpoint(remote["id"], remote["token"], 1, [hit("Reddit")])
    jobs.checkpoint(fallback["id"], fallback["token"], 0, [hit("Reddit", "not_found")])
    jobs.raw_done(fallback["id"], fallback["token"])
    assert [r["platform"] for r in jobs.rows(jobs.get(fallback["id"]))] == ["GitHub", "Reddit"]


def test_checkpoint_replays_are_idempotent_and_urls_are_canonical(setup):
    queued()
    job = jobs.claim("colab:worker", versions())
    jobs.checkpoint(job["id"], job["token"], 0, [hit()])
    jobs.checkpoint(job["id"], job["token"], 0, [hit()])
    assert jobs.get(job["id"])["checked"] == 1
    assert jobs.rows(jobs.get(job["id"]))[0]["url"] == "https://github.com/fixture"
    changed = hit(verdict="not_found")
    with pytest.raises(ValueError):
        jobs.checkpoint(job["id"], job["token"], 0, [changed])
    with pytest.raises(ValueError):
        jobs.checkpoint(job["id"], job["token"], 1, [hit()])
    with pytest.raises(ValueError):
        jobs.raw_done(job["id"], job["token"])


def test_corrupt_checkpoint_cannot_be_finalized(setup):
    memory, _ = setup
    queued()
    job = jobs.claim("colab:worker", versions())
    complete_raw(job)
    ref = jobs.get(job["id"])["refs"][0]
    memory.set(f"{jobs.DATA}/{job['id']}/chunks/{ref['path']}", [hit()])
    with pytest.raises(RuntimeError, match="corrupt"):
        jobs.rows(jobs.get(job["id"]))


def test_provider_999_and_firebase_null_removal_round_trip(setup, monkeypatch):
    memory, _ = setup
    original = memory.transaction

    def firebase_write(path, callback):
        def without_nulls(value):
            if isinstance(value, dict):
                return {k: without_nulls(v) for k, v in value.items() if v is not None}
            if isinstance(value, list):
                return [without_nulls(v) for v in value]
            return value
        return original(path, lambda old: without_nulls(callback(old)))

    monkeypatch.setattr(memory, "transaction", firebase_write)
    queued(scope="standard")
    job = jobs.claim("colab:worker", versions())
    rows = [{"platform": "GitHub", "exists": False, "status_code": 999,
             "match_score": None, "profile_pic_url": "https://[invalid"}]
    jobs.checkpoint(job["id"], job["token"], 0, rows)
    jobs.checkpoint(job["id"], job["token"], 0, rows)
    stored = jobs.rows(jobs.get(job["id"]))
    assert stored[0]["status_code"] == 999
    assert stored[0]["exists"] is False
    assert "match_score" not in stored[0]
    assert "profile_pic_url" not in stored[0]


def test_worker_claim_after_firebase_removes_empty_lists(setup):
    memory, client = setup
    job = queued()
    stored = memory.get(jobs.ROOT)
    for field in ("names", "refs", "charged", "guest_receipt_path"):
        stored[job["id"]].pop(field, None)
    memory.set(jobs.ROOT, stored)
    response = client.post('/api/scan-worker/claim', json={
        'worker_id': 'worker-fixture-123', 'catalogues': versions(),
        'protocol': scan_engine.PROTOCOL},
        headers={'Authorization': 'Bearer ' + config.SCAN_WORKER_TOKEN})
    assert response.status_code == 200
    assert response.json['job']['id'] == job['id']
    assert response.json['job']['names'] == []


def test_one_account_cannot_fill_the_queue_with_unlimited_extended_scans(setup, monkeypatch):
    memory, client = setup
    monkeypatch.setattr(config, "SCAN_JOB_LIMIT", 8)
    until = plans._now_ms() + 86_400_000
    memory.set("web/users/u", {"subscription": {"id": "I-X", "status": "active", "period": "trial", "until": until}})
    who = {"owner": "pro", "uid": "u"}
    monkeypatch.setattr(scan_job_api, "_owner", lambda api: (who["owner"], who["uid"]))
    monkeypatch.setattr(api, "_admit_scan", lambda scope, cached, job_id=None, free=False:
                        (who["uid"], plans.consume_extended_scan(who["uid"], job_id=job_id)))

    def start(request_id, scope="extended"):
        with api.app.test_request_context():
            return api.app.make_response(scan_job_api._handle(
                api, {"username": "fixture", "scope": scope, "request_id": request_id}, True))
    assert start("first-request-0001").status_code == 200
    assert start("second-request-001").status_code == 200
    assert start("second-request-001").status_code == 200  # a reconnect is not another scan
    refused = start("third-request-0001")
    assert refused.status_code == 429 and refused.get_json()["code"] == "extended_scans_running"
    assert len(memory.get(jobs.ROOT)) == 2 and len(memory.get("web/users/u")["scan_job_receipts"]) == 2
    # Other people, and this person's other scans, are unaffected.
    jobs.reserve("d" * 32, "fixture", "extended", False, "someone-else", "v")
    jobs.reserve("e" * 32, "fixture", "full", False, "pro", "u")
    # It is a limit on running at once, not on how many: a finished scan frees its place.
    done = next(key for key, job in memory.get(jobs.ROOT).items() if job["owner"] == "pro")
    stored = memory.get(jobs.ROOT)
    stored[done]["status"] = "complete"
    memory.set(jobs.ROOT, stored)
    assert start("fourth-request-001").status_code == 200


def test_global_render_capacity_and_queue_bound(setup, monkeypatch):
    queued()
    queued("b" * 32)
    with pytest.raises(jobs.Busy):
        queued("c" * 32)
    clock = jobs.get("a" * 32)["created"] + 21
    monkeypatch.setattr(jobs.time, "time", lambda: clock)
    first = jobs.claim("render")
    assert first is not None
    assert jobs.claim("render") is None
    # Colab can still take the independent second job.
    assert jobs.claim("colab:worker", versions())["id"] != first["id"]


def test_two_colab_workers_claim_different_jobs(setup):
    _, client = setup
    first = queued()
    second = queued("b" * 32)
    headers = {"Authorization": "Bearer " + config.SCAN_WORKER_TOKEN}
    replies = [client.post("/api/scan-worker/claim", json={
        "worker_id": f"worker-fixture-00{slot}", "catalogues": versions(),
        "protocol": scan_engine.PROTOCOL,
    }, headers=headers) for slot in (1, 2)]
    assert [reply.status_code for reply in replies] == [200, 200]
    assert {reply.json["job"]["id"] for reply in replies} == {first["id"], second["id"]}
    assert jobs.get(first["id"])["executor"] != jobs.get(second["id"])["executor"]


def test_worker_catalogue_mismatch_is_not_dispatched(setup):
    queued()
    assert jobs.claim("colab:old-worker", {"full": "old-version"}) is None


def test_worker_exception_hands_off_same_job(setup):
    queued()
    job = jobs.claim("colab:worker", versions())
    jobs.checkpoint(job["id"], job["token"], 0, [hit()])
    jobs.release(job["id"], job["token"])
    fallback = jobs.claim("render")
    assert fallback["id"] == job["id"]
    assert fallback["names"] == ["GitHub"]


def test_cancellation_fences_remote_and_finalizer(setup):
    queued()
    remote = jobs.claim("colab:worker", versions())
    jobs.fail(remote["id"], cancelled=True)
    with pytest.raises(jobs.LostLease):
        jobs.heartbeat(remote["id"], remote["token"])
    assert jobs.claim("render") is None


def test_paid_admission_and_refund_are_each_once(setup):
    memory, _ = setup
    memory.set("web/users/u", {"extended": {"scans_left": 2}})
    job_id = "a" * 32
    jobs.reserve(job_id, "fixture", "extended", False, "owner", "u")
    assert plans.consume_extended_scan("u", job_id) == "extended_pack"
    assert plans.consume_extended_scan("u", job_id) == "extended_pack"
    assert plans.get_account("u")["extended_scans_left"] == 1
    plans.refund_full_scan("u", "extended_pack", job_id)
    plans.refund_full_scan("u", "extended_pack", job_id)
    assert plans.get_account("u")["extended_scans_left"] == 2


def test_standard_and_guest_admission_retry_do_not_charge_twice(setup):
    jobs.reserve("a" * 32, "fixture", "standard", False, "owner", "u")
    source = plans.consume_standard_scan("u", "a" * 32)
    assert plans.consume_standard_scan("u", "a" * 32) == source
    assert plans.get_account("u")["standard_scans_left"] == plans.FREE_STANDARD_SCANS_PER_DAY - 1
    plans.refund_full_scan("u", source, "a" * 32)
    plans.refund_full_scan("u", source, "a" * 32)
    assert plans.get_account("u")["standard_scans_left"] == plans.FREE_STANDARD_SCANS_PER_DAY
    assert plans.consume_guest_scan("192.0.2.1", "b" * 32) == plans.GUEST_SCANS_PER_DAY - 1
    assert plans.consume_guest_scan("192.0.2.1", "b" * 32) == plans.GUEST_SCANS_PER_DAY - 1
    assert plans.consume_guest_scan("192.0.2.1") == plans.GUEST_SCANS_PER_DAY - 2


def test_worker_endpoint_auth_and_no_customer_secrets_in_claim(setup):
    _, client = setup
    queued(uid="private-user")
    payload = {"worker_id": "worker-id-is-long-enough", "catalogues": versions(), "protocol": 1}
    assert client.post("/api/scan-worker/claim", json=payload).status_code == 401
    response = client.post("/api/scan-worker/claim", json=payload,
                           headers={"Authorization": "Bearer " + config.SCAN_WORKER_TOKEN})
    assert response.status_code == 200
    job = response.json["job"]
    assert job["username"] == "fixture"
    assert not {"uid", "owner", "charged", "refs", "FIREBASE_SERVICE_ACCOUNT"}.intersection(job)


def test_worker_payload_validation_and_disabled_mode(setup, monkeypatch):
    _, client = setup
    queued()
    remote = jobs.claim("colab:worker", versions())
    auth = {"Authorization": "Bearer " + config.SCAN_WORKER_TOKEN}
    base = {"job_id": remote["id"], "lease_token": remote["token"], "sequence": 0}
    for rows in ([hit("unknown")], [hit()] * 33, "not-a-list"):
        assert client.post("/api/scan-worker/checkpoint", json={**base, "rows": rows},
                           headers=auth).status_code == 422
    assert client.post("/api/scan-worker/checkpoint", json={**base, "rows": [hit()]},
                       headers=auth).status_code == 200
    jobs.fail(remote["id"], cancelled=True)
    assert client.post("/api/scan-worker/heartbeat", json=base, headers=auth).status_code == 409
    monkeypatch.setattr(config, "SCAN_OFFLOAD_ENABLED", False)
    assert client.post("/api/scan-worker/claim", json={}, headers=auth).status_code == 401


def test_memory_storage_refused_in_production(setup, monkeypatch):
    _, client = setup
    monkeypatch.setattr(config, "IS_PRODUCTION", True)
    response = client.post("/api/username/stream", json={"username": "fixture", "scope": "full"})
    assert response.status_code == 503
    assert not storage.store.get(jobs.ROOT)


def test_api_replay_resumes_same_job_and_ownership_is_enforced(setup, monkeypatch):
    _, client = setup
    monkeypatch.setattr(api, "_signed_in_user", lambda: {"sub": "u"})
    body = {"username": "fixture", "scope": "full", "request_id": "request-id-long-enough"}
    first = client.post("/api/username/stream", json=body, buffered=False)
    job_event = json.loads(next(first.response))
    first.close()
    job_id = job_event["job_id"]
    again = client.post("/api/username/stream", json=body, buffered=False)
    assert json.loads(next(again.response))["job_id"] == job_id
    again.close()
    assert plans.get_account("u")["standard_scans_left"] == plans.FREE_STANDARD_SCANS_PER_DAY - 1
    assert client.get(f"/api/username/jobs/{job_id}").status_code == 200
    monkeypatch.setattr(api, "_signed_in_user", lambda: {"sub": "different-user"})
    assert client.get(f"/api/username/jobs/{job_id}").status_code == 404
    assert client.delete(f"/api/username/jobs/{job_id}").status_code == 404


def test_finalizer_uses_saved_checks_preserves_server_optional_features(setup, monkeypatch):
    queued()
    remote = jobs.claim("colab:worker", versions())
    complete_raw(remote)
    finalizer = jobs.claim("render")
    calls = []
    monkeypatch.setattr(search, "_run_full", lambda username, **kw:
        (calls.append(kw), {"status": "ok", "query": {"username": username, "scope": "full"},
                           "summary": {}, "results": {"profiles": [], "mentions": []}})[1])
    scan_job_runner.execute(finalizer)
    job = jobs.get(remote["id"])
    assert job["status"] == "complete"
    assert len(calls[0]["sweep_results"][0]) == 2
    assert job["history_id"] is None
    assert history.list_scans("u") == []
    assert jobs.result(job)["status"] == "ok"


def test_guest_stream_and_result_do_not_leak_locked_platforms(setup, monkeypatch):
    _, client = setup
    monkeypatch.setattr(api, "_signed_in_user", lambda: None)
    body = {"username": "fixture", "scope": "standard", "request_id": "guest-request-long-enough"}
    response = client.post("/api/username/stream", json=body, buffered=False)
    job_id = json.loads(next(response.response))["job_id"]
    response.close()
    remote = jobs.claim("colab:worker", versions())
    complete_raw(remote)
    finalizer = jobs.claim("render")
    full = {"status": "ok", "query": {}, "results": {"profiles": [
        {"platform": "SecretOutsidePreview", "url": "https://example.com/fixture"}]},
        "exposures": [{"email": "private@example.com"}], "platform_checks": []}
    jobs.finish(job_id, finalizer["token"], full)
    result = client.get(f"/api/username/jobs/{job_id}").json["data"]
    assert len(result["results"]["profiles"]) == 0
    assert "exposures" not in result
    assert "private@example.com" not in json.dumps(result)
    assert result["guest_preview"]["visible_cards"] == 0


@pytest.mark.parametrize("reader", ["poll", "stream"])
@pytest.mark.parametrize("charged,locked", [(plans.PREVIEW_SOURCE, True), (None, False)])
def test_free_extended_preview_locks_the_durable_stream_and_poll(setup, monkeypatch, charged, locked, reader):
    """Production path: the poll, and the live and final stream, hide the same finds."""
    monkeypatch.setattr(api, "_standard_platform_names", lambda: frozenset({"GitHub"}))
    monkeypatch.setattr(api, "EXTENDED_PREVIEW_CARDS", 1)
    monkeypatch.setattr(api, "_signed_in_user", lambda: {"sub": "u"})
    jobs.reserve("a" * 32, "fixture", "extended", False, scan_job_api._owner(api)[0], "u")
    jobs.admit("a" * 32, charged)
    # The real fingerprint is cached for the process, so ask for the one in use.
    remote = jobs.claim("colab:worker", {"extended": jobs.engine_fingerprint("extended", False)})
    rows = [hit(), hit("Reddit"), hit("SecretForum")]
    monkeypatch.setattr(jobs, "chunk", lambda *a: rows)  # what the workers saved so far
    jobs.checkpoint(remote["id"], remote["token"], 0, [hit(), hit("Reddit")])
    live = scan_job_api.events(api, remote["id"])
    text = "".join(next(live) for _ in range(5))  # job, progress, three finds
    live.close()
    jobs.raw_done(remote["id"], remote["token"])
    finalizer = jobs.claim("render")
    jobs.finish(remote["id"], finalizer["token"], {
        "status": "ok", "query": {"username": "fixture", "scope": "extended"}, "errors": [],
        "results": {"profiles": rows, "documents": [], "mentions": []}, "summary": {"profiles": 3, "total": 3},
        "identity_clusters": [], "platform_checks": rows, "unverified": [], "rejected": []})
    # Reading a finished report deletes it, so each reader gets its own job.
    body = setup[1].get(f"/api/username/jobs/{remote['id']}" + ("/stream" if reader == "stream" else "")).get_data(as_text=True)
    assert ('"found_locked"' in text) is locked and ("SecretForum" in text) is not locked
    assert ("SecretForum" in body) is not locked
    assert ('"extended_preview"' in body) is locked
    assert "GitHub" in body


def test_render_fallback_skips_completed_checkpoints(setup, monkeypatch):
    queued()
    remote = jobs.claim("colab:worker", versions())
    jobs.checkpoint(remote["id"], remote["token"], 0, [hit()])
    jobs.release(remote["id"], remote["token"])
    fallback = jobs.claim("render")
    seen = []
    def batches(*args, **kwargs):
        seen.extend(args[3])
        yield [hit("Reddit", "not_found")]
    monkeypatch.setattr(scan_engine, "enumerate_batches", batches)
    scan_job_runner.execute(fallback)
    assert seen == ["GitHub"]
    assert jobs.get(remote["id"])["status"] == "raw_done"


def test_failed_job_refunded_after_coordinator_restart(setup):
    memory, _ = setup
    memory.set("web/users/u", {"extended": {"scans_left": 1}})
    job = queued(scope="extended")
    source = plans.consume_extended_scan("u", job["id"])
    # Admission metadata is normally persisted by the API.
    def charged(current):
        current[job["id"]]["charged"] = source
        return current
    memory.transaction(jobs.ROOT, charged)
    jobs.fail(job["id"])
    scan_job_runner.maintenance()
    scan_job_runner.maintenance()
    assert plans.get_account("u")["extended_scans_left"] == 1


def test_enumerator_never_probes_committed_rows(setup, monkeypatch):
    called = []
    monkeypatch.setattr(scan_engine.Sweep, "probe", lambda self, p:
                        (called.append(p["name"]), hit(p["name"], "not_found"))[1])
    batches = list(scan_engine.enumerate_batches("fixture", "full", completed=["GitHub"],
                                                concurrency=1, deadline_seconds=5))
    assert called == ["Reddit"]
    assert len([r for batch in batches for r in batch]) == 1


def test_worker_client_refuses_redirects_and_lease_loss(setup):
    from tools.colab_worker import Worker, LeaseLost
    class HTTP:
        def post(self, url, **kwargs):
            assert kwargs["allow_redirects"] is False
            class Response:
                status_code = 409
            return Response()
    client = Worker("https://myrecon.onrender.com", config.SCAN_WORKER_TOKEN, http=HTTP())
    with pytest.raises(LeaseLost):
        client.call("heartbeat", {})
    with pytest.raises(ValueError):
        Worker("http://example.com", config.SCAN_WORKER_TOKEN)


def test_admission_recovers_after_charge_before_queue_publish(setup, monkeypatch):
    memory, _ = setup
    job_id = "d" * 32
    memory.set("web/users/u", {"extended": {"scans_left": 2}})
    job = jobs.reserve(job_id, "fixture", "extended", False, "owner", "u")
    plans.consume_extended_scan("u", job_id)
    monkeypatch.setattr(jobs.time, "time", lambda: job["created"] + 61)
    scan_job_runner.maintenance()
    assert jobs.get(job_id)["status"] == "queued"
    assert jobs.get(job_id)["charged"] == "extended_pack"
    assert plans.get_account("u")["extended_scans_left"] == 1


def test_offloaded_cache_is_disabled_and_new_scan_spends_credit(setup, monkeypatch):
    memory, client = setup
    monkeypatch.setattr(config, "CACHE_ENABLED", True)
    monkeypatch.setattr(api, "_signed_in_user", lambda: {"sub": "u"})
    memory.set("web/users/u", {"extended": {"scans_left": 1}})
    api._cache.set(api._cache_key("username_extended", "cached-fixture"),
                   {"status": "ok", "query": {}, "summary": {}, "results": {}})
    response = client.post("/api/username/stream", json={"username": "cached-fixture", "scope": "extended"}, buffered=False)
    assert json.loads(next(response.response))["type"] == "job"
    response.close()
    assert plans.get_account("u")["extended_scans_left"] == 0


def test_colab_client_to_api_to_final_report_round_trip(setup, monkeypatch):
    from urllib.parse import urlsplit
    from tools.colab_worker import Worker
    memory, client = setup
    monkeypatch.setattr(api, "_signed_in_user", lambda: {"sub": "u"})
    monkeypatch.setattr(scan_engine.Sweep, "probe", lambda self, p: hit(p["name"],
                        "found" if p["name"] == "GitHub" else "not_found"))
    monkeypatch.setattr(search, "_enrich_profiles", lambda *a, **k: None)
    monkeypatch.setattr(search, "_code_exposure", lambda *a, **k: [])
    class HTTP:
        def post(self, url, **kwargs):
            response = client.post(urlsplit(url).path, json=kwargs["json"], headers=kwargs["headers"])
            class Response:
                status_code = response.status_code
                def json(self): return response.json
                def raise_for_status(self):
                    assert 200 <= response.status_code < 300, response.json
            return Response()
        def close(self): pass
    stream = client.post("/api/username/stream", json={"username": "fixture", "scope": "full",
                          "request_id": "round-trip-request-id"}, buffered=False)
    job_id = json.loads(next(stream.response))["job_id"]
    stream.close()
    worker = Worker("https://myrecon.onrender.com", config.SCAN_WORKER_TOKEN, http=HTTP())
    remote = worker.call("claim", {"worker_id": worker.worker_id,
                                  "catalogues": worker.catalogues, "protocol": 1})["job"]
    worker.execute(remote)
    finalizer = jobs.claim("render")
    scan_job_runner.execute(finalizer)
    result = client.get(f"/api/username/jobs/{job_id}").json
    assert result["job_status"] == "complete"
    assert result["data"]["coverage"]["total"] == 2
    assert result["data"]["coverage"]["unchecked"] == 0
    assert result["data"]["results"]["profiles"][0]["platform"] == "GitHub"
    assert history.list_scans("u") == []
    assert plans.get_account("u")["standard_scans_left"] == plans.FREE_STANDARD_SCANS_PER_DAY - 1


def test_legacy_history_delete_erases_stored_payload(setup):
    memory, _ = setup
    memory.set("web/scans/u/legacy", {"query": {"username": "private"}})
    memory.set("web/history/u/legacy", {"handle": "private"})
    history.delete("u", "legacy")
    assert not memory.get("web/scans/u/legacy")
    assert not memory.get("web/history/u/legacy")


def test_stream_limit_refuses_before_admission_and_releases_on_disconnect(setup, monkeypatch):
    _, client = setup
    monkeypatch.setattr(api, "_signed_in_user", lambda: {"sub": "u"})
    monkeypatch.setattr(scan_job_api, "_wait_slots", threading.BoundedSemaphore(1))
    body = {"username": "fixture", "scope": "full", "request_id": "bounded-connections-request"}
    first = client.post("/api/username/stream", json=body, buffered=False)
    next(first.response)
    refusal = client.post("/api/username/stream", json={**body, "request_id": "other-connections-request"})
    assert refusal.status_code == 429
    assert plans.get_account("u")["standard_scans_left"] == plans.FREE_STANDARD_SCANS_PER_DAY - 1
    first.close()
    second = client.post("/api/username/stream", json=body, buffered=False)
    assert second.status_code == 200
    next(second.response)
    second.close()


def test_completed_report_is_never_saved_even_during_maintenance(setup, monkeypatch):
    queued()
    remote = jobs.claim("colab:worker", versions())
    complete_raw(remote)
    finalizer = jobs.claim("render")
    monkeypatch.setattr(search, "_run_full", lambda *a, **k: {
        "status": "ok", "query": {"username": "fixture"}, "summary": {}, "results": {}})
    real_save = history.save
    monkeypatch.setattr(history, "save", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("offline")))
    scan_job_runner.execute(finalizer)
    assert jobs.get(remote["id"])["status"] == "complete"
    assert not jobs.get(remote["id"]).get("history_id")
    monkeypatch.setattr(history, "save", real_save)
    scan_job_runner.maintenance()
    assert not jobs.get(remote["id"]).get("history_id")
    assert history.list_scans("u") == []


@pytest.mark.parametrize("state,age,compatible", [
    ("stopped", 0, True), ("idle", 60, True), ("idle", 0, False),
    ("busy", 0, True), ("recovering", 0, True),
])
def test_fallback_immediate_without_ready_matching_worker(setup, state, age, compatible):
    memory, _ = setup
    memory.set("web/scan_workers", {"worker": {"state": state,
        "last_seen_at": jobs.time.time() - age,
        "catalogues": versions() if compatible else {"full": "old"}}})
    queued()
    assert jobs.claim("render")["executor"] == "render"


def test_fallback_immediate_when_no_workers_exist(setup):
    queued()
    assert jobs.claim("render")["executor"] == "render"


def test_healthy_worker_gets_configured_pickup_window_and_lease_remains_exclusive(setup, monkeypatch):
    memory, _ = setup
    now = jobs.time.time()
    monkeypatch.setattr(jobs.time, "time", lambda: now)
    memory.set("web/scan_workers", {"ready": {"state": "idle",
        "last_seen_at": now, "catalogues": versions()}})
    queued()
    assert jobs.claim("render") is None
    monkeypatch.setattr(jobs.time, "time", lambda: now + 20)
    assert jobs.claim("render")["executor"] == "render"
    assert jobs.claim("colab:worker", versions()) is None


def test_presence_failure_does_not_block_fallback(setup, monkeypatch):
    memory, _ = setup
    queued()
    original = memory.get
    def read(path):
        if path == "web/scan_workers":
            raise OSError("presence unavailable")
        return original(path)
    monkeypatch.setattr(memory, "get", read)
    assert jobs.claim("render")["executor"] == "render"


def test_idle_polling_skips_dispatch_reads_and_preserves_concurrent_reserve(setup, monkeypatch):
    memory, client = setup
    # Initial unknown signal scans ROOT once and clears signal.
    assert jobs.pending_dispatch() is True
    assert jobs.claim("render") is None
    assert jobs.pending_dispatch() is False
    assert jobs.pending_maintenance() == (False, False)

    root_reads = []
    original_tx = memory.transaction
    original_get = memory.get
    monkeypatch.setattr(memory, "get", lambda p: (root_reads.append(p) if p == jobs.ROOT else None, original_get(p))[1])
    monkeypatch.setattr(memory, "transaction", lambda p, fn: (root_reads.append(p) if p == jobs.ROOT else None, original_tx(p, fn))[1])

    auth = {"Authorization": "Bearer " + config.SCAN_WORKER_TOKEN}
    res = client.post("/api/scan-worker/claim", json={
        "worker_id": "worker-idle-poll-1234",
        "catalogues": versions(),
        "protocol": scan_engine.PROTOCOL,
    }, headers=auth)
    assert res.status_code == 200
    assert res.json["job"] is None
    assert jobs.pending_dispatch() is False
    assert root_reads == []

    # Simulated concurrent reserve after seq_before snapshot cannot have active signal cleared.
    seq_before = jobs.read_signal_seq()
    queued("f" * 32)
    jobs._sync_signal({"active": False, "maint": False, "prune_at": 0}, seq_before)
    assert jobs.pending_dispatch() is True


@pytest.mark.parametrize("scope", ["full", "extended"])
def test_failed_unlimited_scan_has_nothing_to_refund_and_is_settled(setup, scope):
    memory, _ = setup
    record = {"pass": {"plan": "pass_month", "until": plans._now_ms() + 86_400_000},
              "extended": {"scans_left": 2}}
    memory.set("web/users/u", record)
    job = queued(scope=scope)
    consume = plans.consume_extended_scan if scope == "extended" else plans.consume_standard_scan
    assert consume("u", job["id"]) is None
    jobs.fail(job["id"])
    scan_job_runner.maintenance()
    assert jobs.get(job["id"])["refund_done"] is True
    assert memory.get("web/users/u")["extended"] == {"scans_left": 2}  # older credits stay as they were


def test_settled_refund_avoids_repeated_user_reads(setup, monkeypatch):
    memory, _ = setup
    memory.set("web/users/u", {"extended": {"scans_left": 1}})
    job = queued(scope="extended")
    source = plans.consume_extended_scan("u", job["id"])
    memory.transaction(jobs.ROOT, lambda cur: (cur[job["id"]].__setitem__("charged", source), cur)[1])
    jobs.fail(job["id"])
    scan_job_runner.maintenance()
    scan_job_runner.maintenance()
    assert jobs.get(job["id"]).get("refund_done") is True

    user_reads = []
    original_get = memory.get
    monkeypatch.setattr(memory, "get", lambda p: (user_reads.append(p) if p.startswith("web/users/") else None, original_get(p))[1])
    scan_job_runner.maintenance()
    assert user_reads == []


def test_worker_still_sending_the_retired_twin_lane_takes_general_work(setup):
    # Colab notebooks started before the Audio Twin page was retired (11 Dec
    # 2026) keep sending lane "twin" until they restart. They must not be
    # refused or left idle: the lane is ignored and the next queued scan is theirs.
    _, client = setup
    job = queued("c" * 32, scope="standard")
    reply = client.post("/api/scan-worker/claim", json={
        "worker_id": "worker-fixture-003", "worker_label": "Auto CPU worker 3 twin",
        "catalogues": versions(), "protocol": scan_engine.PROTOCOL, "lane": "twin",
    }, headers={"Authorization": "Bearer " + config.SCAN_WORKER_TOKEN})
    assert reply.status_code == 200
    assert reply.json["job"]["id"] == job["id"]
