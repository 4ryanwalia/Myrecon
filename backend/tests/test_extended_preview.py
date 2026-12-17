"""One locked Extended scan for a free account: real finds, nothing leaked."""
import json

import pytest

import app as app_module
import config
from core import plans, store
from modules import sweep

UID = "dev-test-user"
USER = "web/users/" + UID
STANDARD = [p["name"] for p in sweep.CATALOGUE[:2]]
EXTRA = [p["name"] for p in sweep.EXTRA[:7]]


def card(name, confidence="high"):
    return {"platform": name, "url": f"https://{name}.example/nasa", "category": "profile",
            "exists": True, "confidence": confidence, "username": "nasa"}


def report():
    """Two Standard finds, six Extended-only finds (one weak), one Extended miss."""
    found = [card(STANDARD[0]), card(STANDARD[1]), card(EXTRA[0], "medium"), *map(card, EXTRA[1:5]), card(EXTRA[5], "low")]
    return {"status": "ok", "query": {"username": "nasa", "scope": "extended"}, "partial": False, "errors": [],
            "summary": {"total": 8, "profiles": 8, "documents": 0, "mentions": 0, "clusters": 2, "checked": 9, "rejected": 1},
            "coverage": {"total": 3175}, "results": {"profiles": found, "documents": [], "mentions": []},
            "identity_clusters": [{"platforms": [{"platform": STANDARD[0]}, {"platform": EXTRA[4]}]},
                                  {"platforms": [{"platform": STANDARD[0]}, {"platform": STANDARD[1]}]}],
            "exposures": [], "unverified": [], "rejected": [{"platform": EXTRA[6], "url": "x"}],
            "platform_checks": [{"platform": c["platform"], "verdict": "found", "url": c["url"]} for c in found]}


@pytest.fixture(autouse=True)
def setup(monkeypatch):
    mem = store._MemoryStore()
    monkeypatch.setattr(store, "store", mem)
    monkeypatch.setattr(plans, "store", mem)
    monkeypatch.setattr(store, "persistent", lambda: True)
    for name, value in {"DEV_TEST_ACCOUNT": True, "RATE_LIMIT_ENABLED": False, "CACHE_ENABLED": False,
                        "SCAN_OFFLOAD_ENABLED": False}.items():
        monkeypatch.setattr(config, name, value)


def scan(path="/api/username"):
    return app_module.app.test_client().post(path, json={"username": "nasa", "scope": "extended"})


def fake_sweep(monkeypatch):
    from services import search
    monkeypatch.setattr(search, "_run_full", lambda *a, **k: report())


def assert_locked(text):
    """No locked or weak find may appear anywhere in what the browser receives."""
    for name in [EXTRA[0], EXTRA[4], EXTRA[5], EXTRA[6]]:
        assert json.dumps(name)[1:-1] not in text, name


def test_first_extended_scan_shows_three_new_finds_and_locks_the_rest(monkeypatch):
    fake_sweep(monkeypatch)
    response = scan()
    data = response.get_json()
    names = [c["platform"] for c in data["results"]["profiles"]]
    assert names == [STANDARD[0], STANDARD[1], EXTRA[1], EXTRA[2], EXTRA[3]]
    assert data["extended_preview"] == {"shown": 3, "hidden": 2, "unconfirmed": 1}
    assert data["summary"]["profiles"] == 5 and len(data["identity_clusters"]) == 1
    assert_locked(response.get_data(as_text=True))


def test_the_preview_is_one_time_and_then_asks_for_pro(monkeypatch):
    fake_sweep(monkeypatch)
    assert plans.get_account(UID)["extended_preview_available"]
    assert scan().status_code == 200
    assert not plans.get_account(UID)["extended_preview_available"]
    refused = scan()
    assert refused.status_code == 402 and refused.get_json()["code"] == "upgrade_required"


def test_paying_customers_always_get_the_complete_report(monkeypatch):
    fake_sweep(monkeypatch)
    plans.grant_pass(UID, "pass_week", "order_A")
    data = scan().get_json()
    assert "extended_preview" not in data and len(data["results"]["profiles"]) == 8


def test_old_credits_are_spent_before_any_preview(monkeypatch):
    fake_sweep(monkeypatch)
    plans.grant_pass(UID, "extended", "order_pack")
    assert "extended_preview" not in scan().get_json()
    assert plans.get_account(UID)["extended_pack_scans_left"] == 9


@pytest.mark.parametrize("record", [{"basic_trial_used": "I-X"}, {"pass": {"until": 1}}, {"extended": {"scans_left": 0}}])
def test_someone_who_already_had_pro_gets_no_preview(record):
    store.store.set(USER, record)
    assert scan().status_code == 402


def test_a_failed_scan_gives_the_preview_back(monkeypatch):
    from services import search

    def fail(*a, **k):
        raise RuntimeError("boom")
    monkeypatch.setattr(search, "_run_full", fail)
    app_module.app.testing = False
    try:
        assert scan().status_code == 500
    finally:
        app_module.app.testing = True
    assert plans.get_account(UID)["extended_preview_available"]


def test_live_stream_never_names_a_locked_platform(monkeypatch):
    from services import search

    def stream(*a, **k):
        yield {"type": "progress", "percent": 5, "phase": "Checking platforms", "detail": f"[9/3175] {EXTRA[4]}, found"}
        for item in report()["results"]["profiles"]:
            yield {"type": "found", "result": item}
        yield {"type": "complete", "data": report()}
    monkeypatch.setattr(search, "stream_username", stream)
    text = scan("/api/username/stream").get_data(as_text=True)
    events = [json.loads(line) for line in text.splitlines()]
    assert [e["result"]["platform"] for e in events if e["type"] == "found"] == STANDARD
    assert [e["count"] for e in events if e["type"] == "found_locked"] == [1, 2, 3, 4, 5]
    assert events[-1]["data"]["extended_preview"]["hidden"] == 2
    assert_locked(text)


def test_nothing_is_sold_when_extended_found_nothing_new():
    data = report()
    data["results"]["profiles"] = data["results"]["profiles"][:2] + [card(EXTRA[5], "low")]
    assert app_module._extended_preview(data)["extended_preview"] == {"shown": 0, "hidden": 0, "unconfirmed": 1}
