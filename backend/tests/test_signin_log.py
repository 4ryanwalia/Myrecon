"""Sign-in records: say which site a person used, and nothing else about them."""
import time
from datetime import datetime, timedelta, timezone

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

import app as app_module
import config
from core import checkout_log, firebase_auth, plans, signin_log, store

PROJECT = config.FIREBASE_PROJECT_ID
_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
UID = "exampleAccountForTests000001"
NOW = int(time.time())
INDIA = timezone(timedelta(hours=5, minutes=30))


@pytest.fixture(autouse=True)
def setup(monkeypatch):
    mem = store._MemoryStore()
    monkeypatch.setattr(store, "store", mem)
    monkeypatch.setattr(plans, "store", mem)
    monkeypatch.setattr(store, "persistent", lambda: True)
    monkeypatch.setattr(firebase_auth, "_public_keys", lambda force=False: {"k1": _KEY.public_key()})
    monkeypatch.setattr(signin_log, "_seen", set())
    monkeypatch.setattr(checkout_log, "_pruned_on", None)
    monkeypatch.setattr(config, "RATE_LIMIT_ENABLED", False)
    monkeypatch.setattr(config, "DEV_TEST_ACCOUNT", False)


def open_page(origin="https://www.myosintapp.com", uid=UID, signed_in=NOW - 60, **claims):
    """What the page asks for after signing in, and again on every later page."""
    token = jwt.encode({"iss": f"https://securetoken.google.com/{PROJECT}", "aud": PROJECT, "sub": uid,
                        "email": "person@example.com", "name": "A Person", "iat": NOW - 5,
                        "auth_time": signed_in, "exp": NOW + 3600, **claims},
                       _KEY, algorithm="RS256", headers={"kid": "k1"})
    headers = {"Authorization": "Bearer " + token, **({"Origin": origin} if origin else {})}
    response = app_module.app.test_client().get("/api/me", headers=headers)
    assert response.status_code == 200 and response.get_json()["account"]["uid"] == uid
    return response


def saved():
    return store.store.get(signin_log.PREFIX) or {}


@pytest.mark.parametrize("origin,site", [
    ("https://www.myosintapp.com", "myosintapp.com"), ("https://myosintapp.com", "myosintapp.com"),
    ("https://www.myrecon.xyz", "myrecon.xyz"), ("https://myrecon.xyz", "myrecon.xyz")])
def test_a_sign_in_names_its_site_and_nothing_else_about_the_person(origin, site):
    open_page(origin)
    stamp = datetime.fromtimestamp(NOW - 60, INDIA)
    # The database lists a day together, with the site readable without opening a record.
    assert saved() == {f"{stamp:%Y%m%dT%H%M%S}_{site.split('.')[0]}_exampleA":
                       {"at": (NOW - 60) * 1000, "uid": UID, "site": site}}
    assert store.store.get("web/users/" + UID) is None  # signing in alone creates no account record


def test_more_pages_and_a_server_restart_do_not_add_sign_ins():
    for _ in range(3):
        open_page()
    signin_log._seen.clear()
    open_page()
    assert len(saved()) == 1


def test_each_new_sign_in_is_its_own_record():
    open_page()
    open_page("https://www.myrecon.xyz", signed_in=NOW - 30)
    open_page(uid="anotherPerson")
    assert len(saved()) == 3
    assert {(r["uid"], r["site"]) for r in saved().values()} == {
        (UID, "myosintapp.com"), (UID, "myrecon.xyz"), ("anotherPerson", "myosintapp.com")}


@pytest.mark.parametrize("case", [
    {"origin": None}, {"origin": "https://example.com"}, {"signed_in": NOW - 91 * 86400},
    {"signed_in": "yesterday"}, {"uid": "a/b"}])
def test_what_cannot_be_placed_is_left_out_and_the_page_still_works(case, monkeypatch):
    if case.get("signed_in") == "yesterday":  # a real token never carries this
        monkeypatch.setattr(app_module, "verify_id_token", lambda token: {"sub": UID, "auth_time": "yesterday"})
        case = {}
    open_page(**case)
    assert not saved()


def test_a_failed_save_never_breaks_the_page_and_is_tried_again(monkeypatch):
    working = store.store.set

    def broken(path, value):
        raise RuntimeError("database down")
    monkeypatch.setattr(store.store, "set", broken)
    open_page()
    monkeypatch.setattr(store.store, "set", working)
    assert not saved()
    open_page()
    assert len(saved()) == 1


def test_records_are_removed_after_the_period_the_privacy_policy_states():
    def day(back):
        return f"{datetime.fromtimestamp(NOW, INDIA) - timedelta(days=back):%Y%m%d}T120000_myrecon_abcdefgh"
    for back in (91, 90, 1):
        store.store.set(f"{signin_log.PREFIX}/{day(back)}", {"site": "myrecon.xyz"})
    checkout_log.prune()  # runs when the server starts, and once a day with new records
    assert set(saved()) == {day(90), day(1)}

    page = signin_log.__file__.replace("\\", "/").rsplit("/backend/", 1)[0] + "/frontend/privacy.html"
    policy = open(page, encoding="utf-8").read()
    assert f"<strong>Sign-in records:</strong> {checkout_log.RETENTION_DAYS} days." in policy
    assert "<strong>Each time you sign in</strong>" in policy
