"""Profile details fetched by the Colab worker and applied by the report step."""
import json
import threading
import time

import pytest

import config
from core import scan_jobs as jobs
from modules import profile_details as details
from modules.enrichment import ProfileEnricher
from services import scan_engine, scan_job_runner, search
from tests.test_scan_jobs import queued, setup, versions  # noqa: F401 - shared fixture
from tools import colab_worker


def match(name, **extra):
    return {"platform": name, "url": f"https://{name.lower()}.example/fixture", "exists": True,
            "confidence": "high", "source": "username_check", "category": "profile", **extra}


class Enricher:
    """Writes the same kinds of values the real one does."""
    fill_username = staticmethod(ProfileEnricher.fill_username)

    def __init__(self, delay=0, empty=(), slow=()):
        self.asked, self.empty, self.slow = [], set(empty), set(slow)

    def enrich(self, row):
        self.asked.append(row["platform"])
        self.fill_username(row)
        if row["platform"] in self.slow:
            time.sleep(1)
        if row["platform"] not in self.empty:
            row.update(bio="Bio of " + row["platform"], followers=12, is_verified=True,
                       profile_pic_url="https://img.example/p.jpg", profile_pic_data=b"bytes",
                       enriched_data={"pins": 3})
        return row


def test_report_is_identical_whoever_fetched_the_details(monkeypatch):
    names = ["Instagram", "GitHub", "Reddit", "Vimeo"]
    local, remote = [[match(n) for n in names] for _ in range(2)]
    monkeypatch.setattr(search, "ProfileEnricher", Enricher)
    search._enrich_profiles(local)
    collector = details.Collector("standard", Enricher())
    sent = json.loads(json.dumps(collector.finish([match(n) for n in names])))
    monkeypatch.setattr(Enricher, "enrich", lambda *a: pytest.fail("Render fetched it again"))
    search._enrich_profiles(remote, details=details.clean(sent))
    # Only whether a picture loaded matters after this point, never its bytes.
    for row in local + remote:
        row["profile_pic_data"] = bool(row.get("profile_pic_data"))
    assert remote == local
    from modules.correlator import IdentityCorrelator
    assert (IdentityCorrelator().correlate(remote, target_username="fixture")
            == IdentityCorrelator().correlate(local, target_username="fixture"))


def test_render_fetches_only_what_the_worker_could_not(monkeypatch):
    asked = []
    monkeypatch.setattr(Enricher, "enrich", lambda self, row: asked.append(row["platform"]))
    monkeypatch.setattr(search, "ProfileEnricher", Enricher)
    got = details.clean([{"platform": "Instagram", "fields": {}}, {"platform": "Vimeo", "fields": {}},
                         {"platform": "GitHub", "fields": {"bio": "x"}}])
    search._enrich_profiles([match(n) for n in ("Instagram", "Vimeo", "GitHub", "Medium")], details=got)
    assert sorted(asked) == ["Instagram", "Medium"]


def test_collector_starts_early_and_keeps_the_strongest_matches():
    many = [match(f"Site{n:02}", confidence="medium") for n in range(30)] + [match("YouTube")]
    enricher = Enricher()
    collector = details.Collector("full", enricher)
    for row in many:
        collector.offer(row)
    collector._pool.submit(lambda: None).result(5)
    assert enricher.asked == ["YouTube"]
    sent = collector.finish(many)
    assert [row["platform"] for row in sent] == [row["platform"] for row in details.targets(many)]
    assert len(sent) == details.LIMIT and enricher.asked.count("YouTube") == 1
    assert "profile_pic_data" not in json.dumps(sent) and sent[0]["picture"] is True


def test_a_slow_profile_does_not_hold_up_the_scan():
    collector = details.Collector("standard", Enricher(slow={"Slow"}))
    started = time.monotonic()
    sent = collector.finish([match("Slow"), match("Quick")], seconds=0.2)
    assert [row["platform"] for row in sent] == ["Quick"] and time.monotonic() - started < 0.8
    collector.close()


def test_details_always_fit_in_one_request():
    class Wordy(Enricher):
        def enrich(self, row):
            row.update(bio="\u0939" * 5000, display_name="\u0939" * 5000)
    sent = details.Collector("standard", Wordy()).finish([match(f"S{n}") for n in range(18)])
    assert sent and len(json.dumps(sent)) <= details.MAX_WIRE_BYTES < config.MAX_BODY_BYTES


@pytest.mark.parametrize("bad", [None, "x", 5, [None], [{"platform": 1, "fields": {}}], [{"platform": "A"}],
                                 [{"platform": "", "fields": {}}], [{"platform": "x" * 101, "fields": {}}]])
def test_malformed_details_are_ignored(bad):
    assert details.clean(bad) == {}


def test_details_carry_only_known_safe_values():
    [(name, got)] = details.clean([{"platform": "A", "picture": True, "fields": {
        "bio": 7, "display_name": "Ok", "followers": float("nan"), "following": -1, "posts": True,
        "is_private": "yes", "profile_pic_url": "javascript:alert(1)", "exists": False, "url": "https://evil.example",
        "category": "x", "enriched_data": {"pins": "x", "likes": 4}}}]).items()
    assert name == "A" and got == {"fields": {"display_name": "Ok", "enriched_data": {"likes": 4}}, "picture": True}


def test_a_picture_the_scan_already_found_still_counts(monkeypatch):
    class SamePicture(Enricher):
        def enrich(self, row):
            row["profile_pic_data"] = b"bytes"  # same address, now downloaded
    row = match("GitHub", profile_pic_url="https://img.example/p.jpg")
    sent = details.Collector("standard", SamePicture()).finish([row])
    assert sent == [{"platform": "GitHub", "fields": {}, "picture": True}]
    monkeypatch.setattr(ProfileEnricher, "enrich", lambda *a: pytest.fail("Render fetched it again"))
    search._enrich_profiles([row], details=details.clean(sent))
    assert row["profile_pic_data"]


def send_github_checkpoint(client, job, claimed):
    return client.post("/api/scan-worker/checkpoint", json={
        "job_id": job["id"], "lease_token": claimed["token"], "sequence": 0,
        "rows": [{"platform": "GitHub", "exists": True, "status_code": 200, "match_score": 90, "reason": ""}]},
        headers={"Authorization": "Bearer " + config.SCAN_WORKER_TOKEN})


def test_github_lookup_starts_during_the_scan_and_runs_once(setup, monkeypatch):
    monkeypatch.setattr(scan_engine, "catalogue", lambda *a, **k: [
        {"name": "GitHub", "url": "https://github.com/{username}", "expected": 200, "category": "code"}])
    asked = []
    monkeypatch.setattr(search, "github_commit_emails", lambda name: asked.append(name) or {
        "emails": [{"email": "seen@example.com"}], "protected": False})
    job = queued("a" * 32, "standard")
    claimed = jobs.claim("colab:" + "w" * 20, versions())
    assert send_github_checkpoint(setup[1], job, claimed).status_code == 200
    scan_job_runner._code_checks[job["id"]].result(5)
    assert asked == [job["username"]]
    jobs.raw_done(job["id"], claimed["token"], [{"platform": "GitHub", "fields": {"bio": "x"}}])
    scan_job_runner.execute(jobs.claim("render"))
    data = jobs.result(jobs.get(job["id"]))
    assert data["exposures"][0]["emails"] == [{"email": "seen@example.com"}]
    assert asked == [job["username"]] and job["id"] not in scan_job_runner._code_checks


def test_a_cancelled_scan_forgets_its_github_lookup(setup, monkeypatch):
    monkeypatch.setattr(search, "github_commit_emails", lambda name: {"emails": []})
    job = queued("a" * 32, "standard")
    scan_job_runner.start_code_check(job)
    scan_job_runner.drop_finished_code_checks()
    assert job["id"] in scan_job_runner._code_checks
    jobs.fail(job["id"], cancelled=True)
    scan_job_runner.drop_finished_code_checks()
    assert job["id"] not in scan_job_runner._code_checks


def finished_standard_scan(profiles):
    job = queued("a" * 32, "standard")
    claimed = jobs.claim("colab:x", versions())
    monkey_rows = [{"platform": "GitHub", "exists": True, "status_code": 200, "match_score": 90,
                    "confidence": "high", "reason": "fixture"}]
    jobs.checkpoint(job["id"], claimed["token"], 0, monkey_rows)
    return job, jobs.raw_done(job["id"], claimed["token"], profiles)


@pytest.fixture
def one_platform(setup, monkeypatch):
    monkeypatch.setattr(scan_engine, "catalogue", lambda *a, **k: [
        {"name": "GitHub", "url": "https://github.com/{username}", "expected": 200, "category": "code"}])
    monkeypatch.setattr(search, "_code_exposure", lambda *a, **k: [])
    return setup


def test_details_reach_the_report_and_leave_nothing_behind(one_platform, monkeypatch):
    monkeypatch.setattr(ProfileEnricher, "enrich", lambda *a, **k: pytest.fail("Render fetched it again"))
    job, _ = finished_standard_scan([{"platform": "GitHub", "picture": True, "fields": {"bio": "From the worker"}}])
    scan_job_runner.execute(jobs.claim("render"))
    data = jobs.result(jobs.get(job["id"]))
    [profile] = data["results"]["profiles"]
    assert profile["bio"] == "From the worker" and "profile_pic_data" not in json.dumps(data)
    jobs.discard(job["id"])
    assert "From the worker" not in json.dumps(jobs._job_store._data)


def test_a_worker_without_details_still_gets_a_full_report(one_platform, monkeypatch):
    monkeypatch.setattr(ProfileEnricher, "enrich", lambda self, row, *a: row.update(bio="From Render"))
    job, _ = finished_standard_scan(None)
    scan_job_runner.execute(jobs.claim("render"))
    [profile] = jobs.result(jobs.get(job["id"]))["results"]["profiles"]
    assert profile["bio"] == "From Render"


def test_worker_sends_details_after_its_last_checkpoint(monkeypatch):
    class Quiet:
        def close(self):
            pass
    worker = colab_worker.Worker("https://myrecon.onrender.com", "test-only-token-" * 3, http=Quiet())
    calls = []
    monkeypatch.setattr(worker, "call", lambda action, payload: calls.append((action, payload)) or {})
    monkeypatch.setattr(colab_worker, "ProfileEnricher", Enricher)
    monkeypatch.setattr(scan_engine, "catalogue", lambda *a, **k: [
        {"name": n, "url": "https://x.example/{username}", "expected": 200} for n in ("GitHub", "Vimeo")])
    monkeypatch.setattr(scan_engine, "enumerate_batches", lambda *a: iter([[
        {"platform": "GitHub", "exists": True, "status_code": 200, "match_score": 9, "reason": ""},
        {"platform": "Vimeo", "exists": False, "status_code": 404, "match_score": 0, "reason": ""}]]))
    worker.execute({"id": "a" * 32, "token": "t", "username": "fixture", "scope": "standard", "deep": False,
                    "names": [], "fingerprint": scan_engine.fingerprint("standard")})
    actions = [action for action, _ in calls if action != "heartbeat"]
    assert actions == ["checkpoint", "complete"]
    assert [row["platform"] for row in calls[-1][1]["profiles"]] == ["GitHub"]
    assert threading.active_count() < 50
