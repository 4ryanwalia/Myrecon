"""Photo check: who may use it, what it spends, and what it never gives away.

The provider is always faked here. No test may spend one of the real monthly
searches, and `no_network` makes a forgotten fake fail loudly.
"""
import json
import logging
import time

import pytest
import requests

import app as app_module
import config
from core import firebase_auth, plans, store
from services import photo_check
from tests.test_accounts import _KEY, _token

URL = "/api/photo-check"
SITE = "https://www.myosintapp.com"
KEY = "test-provider-key-do-not-leak"
JPEG = b"\xff\xd8\xff\xe0" + b"0" * 400
TESTER = "owner@example.com"
ROWS = [
    {"title": "A news story", "link": "https://news.example.com/a", "source": "Example News",
     "thumbnail": "https://serpapi.com/searches/1/images/a.jpeg", "date": "2 years ago"},
    {"title": "A post", "link": "https://www.instagram.com/p/abc123/", "source": "Instagram",
     "thumbnail": "https://evil.example/track.gif"},
    {"title": "NASA", "link": "https://x.com/nasa", "source": "X"},
    {"title": "again", "link": "https://x.com/nasa", "source": "X"},
    {"title": "bad", "link": "javascript:alert(1)"},
    {"title": "bad", "link": "https://user:pw@example.com/"},
    "not a row",
]


class Reply:
    def __init__(self, body, status=200):
        self.body, self.status_code = body, status

    def json(self):
        if isinstance(self.body, Exception):
            raise self.body
        return self.body


class Provider:
    """Stands in for SerpApi and records what it was asked."""

    def __init__(self):
        self.calls, self.left = [], 100
        self.upload = Reply({"image_id": "img-1"})
        self.search = Reply({"search_metadata": {"status": "Success"}, "exact_matches": ROWS})

    def __call__(self, method, url, **kw):
        self.calls.append((method, url, kw))
        reply = (Reply({"total_searches_left": self.left}) if url.endswith("/account.json")
                 else self.upload if method == "POST" else self.search)
        if isinstance(reply, Exception):
            raise reply
        return reply

    @property
    def searches(self):
        return [c for c in self.calls if c[1].endswith("/search.json")]


@pytest.fixture(autouse=True)
def setup(monkeypatch):
    monkeypatch.setattr(firebase_auth, "_public_keys", lambda force=False: {"k1": _KEY.public_key()})
    mem = store._MemoryStore()
    monkeypatch.setattr(store, "store", mem)
    monkeypatch.setattr(plans, "store", mem)
    monkeypatch.setattr(store, "persistent", lambda: True)
    for name, value in {"RATE_LIMIT_ENABLED": False, "DEV_TEST_ACCOUNT": False, "IS_PRODUCTION": True,
                        "PHOTO_CHECK_ENABLED": True, "PHOTO_CHECK_SERPAPI_KEY": KEY,
                        "PHOTO_CHECK_WAIT_DAYS": 7,
                        "PHOTO_CHECK_TESTER_EMAILS": frozenset({TESTER})}.items():
        monkeypatch.setattr(config, name, value)
    photo_check._forget_left()


@pytest.fixture
def provider(monkeypatch):
    fake = Provider()
    monkeypatch.setattr(requests, "request", fake)
    return fake


@pytest.fixture
def client():
    return app_module.app.test_client()


def headers(uid="user-1", origin=SITE, **claims):
    out = {"Origin": origin} if origin else {}
    if uid:
        out["Authorization"] = "Bearer " + _token(uid=uid, **claims)
    return out


def make_paid(uid="user-1", kind="subscription"):
    until = int(time.time() * 1000) + 86400000
    record = {"subscription": {"until": until, "scans_left": 5}} if kind == "subscription" else {
        "pass": {"until": until, "plan": "week"}}
    store.store.set(f"web/users/{uid}", {"created": 1, **record})


def post(client, data=JPEG, kind="image/jpeg", **kw):
    return client.post(URL, data=data, content_type=kind, headers=headers(**kw))


WEEK = 7 * 86400


def waiting(uid="user-1"):
    return photo_check.wait_seconds(uid)


# ── Access ───────────────────────────────────────────────────────

def test_switched_off_means_the_route_does_not_exist(client, provider, monkeypatch):
    monkeypatch.setattr(config, "PHOTO_CHECK_ENABLED", False)
    make_paid()
    assert client.get(URL, headers=headers()).status_code == 404
    assert post(client).status_code == 404
    assert client.options(URL, headers={"Origin": SITE}).status_code == 404
    assert provider.calls == []


def test_guests_and_free_accounts_never_reach_the_provider(client, provider):
    guest = post(client, uid=None)
    assert (guest.status_code, guest.get_json()["code"]) == (401, "sign_in_required")
    free = post(client)
    assert (free.status_code, free.get_json()["code"]) == (402, "upgrade_required")
    assert "Photo Search is included with Pro" in free.get_json()["error"]
    assert client.get(URL).get_json() == {"status": "ok", "allowed": False, "reason": "sign_in_required"}
    assert client.get(URL, headers=headers()).get_json() == {
        "status": "ok", "allowed": False, "reason": "upgrade_required"}
    assert provider.calls == []


@pytest.mark.parametrize("kind", ["subscription", "pass"])
def test_paid_accounts_can_run_it(client, provider, kind):
    make_paid(kind=kind)
    assert client.get(URL, headers=headers()).get_json() == {
        "status": "ok", "allowed": True, "unlimited": False, "wait_seconds": 0}
    reply = post(client)
    assert reply.status_code == 200
    assert WEEK - 5 <= reply.get_json()["allowance"]["wait_seconds"] <= WEEK


def test_an_expired_plan_is_refused(client, provider):
    store.store.set("web/users/user-1", {"created": 1, "subscription": {"until": 5, "scans_left": 9}})
    assert post(client).status_code == 402
    assert provider.calls == []


def test_tester_is_unlimited_without_a_plan(client, provider):
    for _ in range(4):
        reply = post(client, uid="owner", email=TESTER, email_verified=True)
        assert reply.status_code == 200
    assert reply.get_json()["allowance"] == {
        "allowed": True, "unlimited": True, "wait_seconds": 0, "site_searches_left": 100}
    assert waiting("owner") == 0


@pytest.mark.parametrize("claims", [
    {"email": TESTER},                                # Google has not verified it
    {"email": TESTER, "email_verified": "true"},
    {"email": "x" + TESTER, "email_verified": True},  # merely contains it
    {"email": "", "email_verified": True},
])
def test_only_the_verified_tester_address_counts(client, provider, claims):
    assert post(client, uid="other", **claims).status_code == 402
    assert provider.calls == []


@pytest.mark.parametrize("origin", ["https://www.myrecon.xyz", "https://evil.example", "http://localhost:4370", None])
def test_only_myosint_may_send_photos_in_production(client, provider, monkeypatch, origin):
    monkeypatch.setattr(config, "ALLOWED_ORIGINS", ["https://www.myrecon.xyz", "http://localhost:4370"])
    make_paid()
    assert post(client, origin=origin).status_code == 403
    assert provider.calls == []


def test_local_pages_work_only_on_a_development_server(client, provider, monkeypatch):
    monkeypatch.setattr(config, "IS_PRODUCTION", False)
    monkeypatch.setattr(config, "ALLOWED_ORIGINS", ["http://localhost:4370", "https://www.myrecon.xyz"])
    make_paid()
    assert post(client, origin="http://localhost:4370").status_code == 200
    assert post(client, origin="https://www.myrecon.xyz").status_code == 403


# ── The upload ───────────────────────────────────────────────────

@pytest.mark.parametrize("data,kind,status,code", [
    (b"", "image/jpeg", 422, "photo_missing"),
    (b"<html>hello</html>", "image/jpeg", 422, "photo_type"),
    (b"GIF89a" + b"0" * 50, "image/gif", 415, "photo_type"),
    (b"{}", "application/json", 415, "photo_type"),
    (JPEG, "multipart/form-data", 415, "photo_type"),
    (JPEG + b"0" * 500_000, "image/jpeg", 413, "payload_too_large"),
], ids=["empty", "not-an-image", "gif", "json", "form", "too-large"])
def test_bad_uploads_cost_nothing(client, provider, data, kind, status, code):
    make_paid()
    reply = post(client, data=data, kind=kind)
    assert (reply.status_code, reply.get_json()["code"]) == (status, code)
    assert provider.searches == [] and waiting() == 0


def test_photos_over_the_global_body_limit_are_accepted_here_only(client, provider):
    make_paid()
    big = JPEG + b"0" * 300_000
    assert len(big) > config.MAX_BODY_BYTES
    assert post(client, data=big).status_code == 200
    other = client.post("/api/domain", data=b'{"domain":"' + b"a" * 300_000 + b'"}',
                        content_type="application/json")
    assert other.status_code == 413


def test_the_true_type_is_sent_on(client, provider):
    make_paid()
    webp = b"RIFF\x00\x00\x00\x00WEBPVP8 " + b"0" * 50
    assert post(client, data=webp, kind="image/jpeg").status_code == 200
    upload = next(c for c in provider.calls if c[0] == "POST")
    assert upload[2]["files"]["image"] == ("photo.webp", webp, "image/webp")


# ── Results ──────────────────────────────────────────────────────

def test_results_are_our_own_shape_with_profiles_first(client, provider):
    make_paid()
    body = post(client).get_json()
    assert [(m["kind"], m["url"], m["handle"]) for m in body["matches"]] == [
        ("profile", "https://x.com/nasa", "nasa"),
        ("social", "https://www.instagram.com/p/abc123/", None),
        ("web", "https://news.example.com/a", None),
    ]
    assert body["counts"] == {"profile": 1, "social": 1, "web": 1} and body["total"] == 3
    assert body["matches"][1]["thumbnail"] is None
    assert body["matches"][2]["thumbnail"].startswith("https://serpapi.com/")
    assert set(body["matches"][0]) == {"kind", "title", "url", "site", "source", "date", "handle", "thumbnail"}


def test_only_exact_copies_are_requested(client, provider):
    make_paid()
    post(client)
    params = provider.searches[0][2]["params"]
    assert params["type"] == "exact_matches" and params["engine"] == "google_lens"


def test_numeric_profiles_do_not_offer_a_username_search():
    row = photo_check.shape([{"title": "x", "link": "https://www.facebook.com/profile.php?id=100"}])["matches"][0]
    assert row["handle"] is None


@pytest.mark.parametrize("url,kind,handle", [
    ("https://someone.blogspot.com/", "profile", "someone"),
    ("https://someone.blogspot.com/2024/05/post.html", "social", "someone"),
    ("https://someone.substack.com/p/a-post", "social", "someone"),
    ("https://x.com/nasa/status/123", "social", "nasa"),
    ("https://www.tiktok.com/@nasa/video/123", "social", "nasa"),
    ("https://www.instagram.com/nasa/p/abc/", "social", "nasa"),
    ("https://www.instagram.com/p/abc/", "social", None),
    ("https://in.pinterest.com/pin/123/", "social", None),
    ("https://m.facebook.com/story.php?id=1", "social", None),
    ("https://www.linkedin.com/in/some-one-1", "profile", "some-one-1"),
    ("https://notx.com/nasa/status/123", "web", None),
    ("https://en.example.org/wiki/NASA", "web", None),
])
def test_profiles_posts_and_pages_are_told_apart(url, kind, handle):
    row = photo_check.shape([{"title": "t", "link": url}])["matches"][0]
    assert (row["kind"], row["handle"]) == (kind, handle)


def test_a_long_social_list_cannot_hide_web_pages():
    rows = [{"link": f"https://www.instagram.com/p/a{i}/"} for i in range(300)]
    rows += [{"link": f"https://example.com/{i}"} for i in range(300)]
    result = photo_check.shape(rows)
    assert result["counts"] == {"profile": 0, "social": 300, "web": 300} and result["total"] == 600
    assert len([m for m in result["matches"] if m["kind"] == "web"]) == photo_check.MAX_PER_KIND


def test_nothing_found_is_a_result_not_a_failure(client, provider):
    make_paid()
    provider.search = Reply({"search_metadata": {"status": "Success"},
                             "error": "Google Lens hasn't returned any results for this query."})
    reply = post(client)
    assert reply.status_code == 200 and reply.get_json()["matches"] == []
    assert waiting() > WEEK - 5


# ── Allowance ────────────────────────────────────────────────────

def later(monkeypatch, seconds):
    now = int(time.time() * 1000) + seconds * 1000
    monkeypatch.setattr(photo_check, "_now_ms", lambda: now)


def test_one_search_then_a_week_of_waiting(client, provider, monkeypatch):
    make_paid()
    assert post(client).status_code == 200
    reply = post(client)
    assert (reply.status_code, reply.get_json()["code"]) == (429, "photo_wait")
    assert reply.get_json()["error"] == "7 days left until your next photo search."
    later(monkeypatch, 3 * 86400 + 60)
    assert post(client).get_json()["error"] == "4 days left until your next photo search."
    later(monkeypatch, WEEK - 60)
    assert post(client).get_json()["error"] == "1 hour left until your next photo search."
    assert len(provider.searches) == 1
    later(monkeypatch, WEEK + 1)
    make_paid()
    assert post(client).status_code == 200
    assert len(provider.searches) == 2


def test_a_trial_search_still_counts_after_the_trial(client, provider):
    until = int(time.time() * 1000) + 86400000
    store.store.set("web/users/user-1", {"created": 1, "basic_trial_used": True, "subscription": {
        "until": until, "period": "trial:1", "status": "active"}})
    assert client.get(URL, headers=headers()).get_json()["wait_seconds"] == 0
    assert post(client).status_code == 200
    store.store.set("web/users/user-1", {"created": 1})             # the trial ends unpaid
    assert client.get(URL, headers=headers()).get_json()["reason"] == "upgrade_required"
    make_paid(kind="pass")                                          # then the same account pays
    assert client.get(URL, headers=headers()).get_json()["wait_seconds"] > WEEK - 5
    assert post(client).get_json()["code"] == "photo_wait"
    assert len(provider.searches) == 1


def test_a_late_refund_cannot_clear_a_newer_search():
    mark = photo_check._reserve("user-1")
    store.store.set("web/photo_usage/user-1", {"last": mark + 1})
    photo_check._refund("user-1", mark)
    assert waiting() > 0
    photo_check._refund("user-1", mark + 1)
    assert waiting() == 0


@pytest.mark.parametrize("seconds,text", [
    (WEEK, "7 days"), (WEEK - 1, "7 days"), (4 * 86400, "4 days"), (86401, "2 days"),
    (86400, "24 hours"), (3601, "2 hours"), (3600, "1 hour"), (5, "1 hour")])
def test_the_wait_is_rounded_up(seconds, text):
    assert photo_check.wait_text(seconds) == text


@pytest.mark.parametrize("break_it", [
    lambda p: setattr(p, "upload", requests.ConnectionError(f"https://serpapi.com/image?api_key={KEY}")),
    lambda p: setattr(p, "upload", Reply({"error": "Invalid image format."}, 400)),
    lambda p: setattr(p, "search", requests.Timeout(f"https://serpapi.com/search.json?api_key={KEY}")),
    lambda p: setattr(p, "search", Reply(ValueError(KEY))),
    lambda p: setattr(p, "search", Reply({"error": f"Invalid API key {KEY}"}, 401)),
    lambda p: setattr(p, "search", Reply({"search_metadata": {"status": "Error"}, "error": "failed"})),
], ids=["upload-down", "upload-refused", "search-timeout", "not-json", "bad-key", "search-error"])
def test_a_failed_search_is_given_back_and_never_shows_the_key(client, provider, caplog, break_it):
    make_paid()
    break_it(provider)
    with caplog.at_level(logging.DEBUG):
        reply = post(client)
    assert (reply.status_code, reply.get_json()["code"]) == (502, "photo_check_failed")
    assert waiting() == 0
    assert KEY not in reply.get_data(as_text=True) and KEY not in caplog.text


def test_when_the_site_has_no_searches_left(client, provider):
    make_paid()
    provider.left = 0
    reply = post(client)
    assert (reply.status_code, reply.get_json()["code"]) == (503, "photo_searches_used_up")
    assert provider.searches == [] and waiting() == 0


def test_running_out_part_way_is_given_back(client, provider):
    make_paid()
    provider.search = Reply({"error": "Your account has run out of searches."}, 429)
    assert post(client).get_json()["code"] == "photo_searches_used_up"
    assert waiting() == 0


def test_no_photo_or_result_is_stored_and_other_routes_do_not_mention_it(client, provider):
    make_paid()
    text = post(client).get_data(as_text=True)
    assert KEY not in text
    saved = json.dumps({k: v for k, v in store.store._data.items()})
    assert "nasa" not in saved and "img-1" not in saved
    assert store.store.get("web/photo_usage/user-1") .keys() == {"last"}
    for path in ("/api/plans", "/api/health"):
        body = client.get(path).get_data(as_text=True)
        assert KEY not in body and TESTER not in body and "photo" not in body.lower()
