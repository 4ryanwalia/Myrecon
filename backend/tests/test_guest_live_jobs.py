"""Durable guest streams and job polls must expose the same visible card identities."""
import json

import app as api
from services import scan_job_api as jobs_api


def test_live_job_cards_match_the_final_and_polled_guest_preview(monkeypatch):
    cards = [{"platform": name, "url": f"https://{name.lower()}.example/profile", "exists": True}
             for name in ("First", "Second", "Third", "Fourth", "Fifth", "HiddenSixth")]
    job = {"id": "a" * 32, "username": "fixture", "scope": "standard", "deep": False,
           "uid": None, "checked": 6, "status": "scanning", "refs": [{"path": "chunk"}]}
    final = {"status": "ok", "query": {}, "results": {"profiles": list(reversed(cards))},
             "exposures": [{"email": "hidden@example.com"}]}
    reads = iter([job, {**job, "status": "complete"}])
    monkeypatch.setattr(jobs_api.jobs, "get", lambda _: next(reads))
    monkeypatch.setattr(jobs_api.jobs, "chunk", lambda *_: cards)
    monkeypatch.setattr(jobs_api.jobs, "result", lambda _: final)
    monkeypatch.setattr(jobs_api.scan_engine, "catalogue", lambda *_: cards)
    monkeypatch.setattr(jobs_api.time, "sleep", lambda _: None)
    monkeypatch.setattr("services.search._live_view", lambda row, _: row)
    emitted = [json.loads(line) for line in jobs_api.events(api, job["id"])]
    visible = [e["result"]["platform"] for e in emitted if e["type"] == "found"]
    assert visible == ["First", "Second", "Third", "Fourth", "Fifth"]
    assert [e["count"] for e in emitted if e["type"] == "found_locked"] == [1]
    projected = emitted[-1]["data"]
    assert [r["platform"] for r in projected["results"]["profiles"]] == visible
    assert jobs_api._visible(api, job, final) == projected
    assert "HiddenSixth" not in json.dumps(emitted)
    assert "hidden@example.com" not in json.dumps(emitted)
    assert final["results"]["profiles"][0]["platform"] == "HiddenSixth"


def test_audio_twin_lane_shows_every_card_but_still_strips_guest_extras(monkeypatch):
    cards = [{"platform": name, "url": f"https://{name.lower()}.example/profile", "exists": True}
             for name in ("First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh")]
    job = {"id": "b" * 32, "username": "fixture", "scope": "standard", "deep": False, "lane": "twin",
           "uid": None, "checked": 7, "status": "scanning", "refs": [{"path": "chunk"}]}
    final = {"status": "ok", "query": {}, "results": {"profiles": list(cards)},
             "exposures": [{"email": "hidden@example.com"}]}
    reads = iter([job, {**job, "status": "complete"}])
    monkeypatch.setattr(jobs_api.jobs, "get", lambda _: next(reads))
    monkeypatch.setattr(jobs_api.jobs, "chunk", lambda *_: cards)
    monkeypatch.setattr(jobs_api.jobs, "result", lambda _: final)
    monkeypatch.setattr(jobs_api.scan_engine, "catalogue", lambda *_: cards)
    monkeypatch.setattr(jobs_api.time, "sleep", lambda _: None)
    monkeypatch.setattr("services.search._live_view", lambda row, _: row)
    emitted = [json.loads(line) for line in jobs_api.events(api, job["id"])]
    assert len([e for e in emitted if e["type"] == "found"]) == 7
    assert not [e for e in emitted if e["type"] == "found_locked"]
    assert len(emitted[-1]["data"]["results"]["profiles"]) == 7
    assert "hidden@example.com" not in json.dumps(emitted)


def test_only_quick_audio_twin_requests_get_the_free_lane():
    assert api.scan_lane({"source": "audio_twin"}, "standard", False) == "twin"
    assert api.scan_lane({"source": "audio_twin"}, "standard", True) is None
    assert api.scan_lane({"source": "audio_twin"}, "full", False) is None
    assert api.scan_lane({}, "standard", False) is None


def test_free_twin_admission_never_spends_the_guest_day(monkeypatch):
    from core import plans
    spent = []
    monkeypatch.setattr(api, "_signed_in_user", lambda: None)
    monkeypatch.setattr(api, "_client_ip", lambda: "203.0.113.9")
    monkeypatch.setattr(plans, "consume_guest_scan", lambda ip, **k: spent.append(ip))
    with api.create_app().test_request_context():
        assert api._admit_scan("standard", False, free=True) == (None, None)
        assert spent == []
        api._admit_scan("standard", False)
        assert spent == ["203.0.113.9"]
