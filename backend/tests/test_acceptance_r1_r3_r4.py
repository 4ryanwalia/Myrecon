"""Cross-module black-box acceptance tests for R1, R3, and R4 contracts.

All HTTP and subprocess boundaries are stubbed so the suite runs deterministically
offline while exercising the real Flask endpoints, service pipelines, CLI, and
publication tooling end to end.
"""

import json
import py_compile
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import app as appmod  # noqa: E402
import config  # noqa: E402
from core.ratelimit import RateLimiter  # noqa: E402
from modules import enrichment, registered_accounts, sweep, username_checker  # noqa: E402
_REAL_SCAN_REGISTERED_ACCOUNTS = registered_accounts.scan_registered_accounts
from modules.email_lookup import EmailLookup  # noqa: E402
from modules.email_native_checks import SERVICES as NATIVE_SERVICES  # noqa: E402
from modules.selected_email_checks import SERVICES as SELECTED_SERVICES  # noqa: E402
from services import email as email_service  # noqa: E402
from services import search as search_service  # noqa: E402


def _mock_stream_response(status: int, body: bytes, url: str):
    resp = Mock(status_code=status, encoding="utf-8", url=url)
    resp.__enter__ = Mock(return_value=resp)
    resp.__exit__ = Mock(return_value=False)
    resp.iter_content.return_value = iter([body])
    return resp


def _setup_offline_username_app(monkeypatch, ig_replies):
    monkeypatch.setattr(config, "RATE_LIMIT_ENABLED", False)
    monkeypatch.setattr(config, "CACHE_ENABLED", False)
    monkeypatch.setattr(config, "SCAN_OFFLOAD_ENABLED", False)
    monkeypatch.setattr(appmod, "_admit_scan", lambda *a, **k: (None, False))
    monkeypatch.setattr(appmod, "_remember", lambda *a, **k: None)
    monkeypatch.setattr(search_service, "_enrich_profiles", lambda *a, **k: None)
    monkeypatch.setattr(search_service, "_code_exposure", lambda *a, **k: [])
    monkeypatch.setattr(search_service, "_has_google", lambda: False)
    monkeypatch.setattr(
        username_checker,
        "PLATFORMS",
        [
            ("Instagram", "https://www.instagram.com/{username}/", 200),
            ("GitHub", "https://github.com/{username}", 200),
        ],
    )

    # GitHub returns 404 via safe_get so only Instagram behaviour drives the test.
    def fake_safe_get(url, **kwargs):
        return SimpleNamespace(status_code=404, text="", content=b"", url=url, headers={})

    monkeypatch.setattr(username_checker, "safe_get", fake_safe_get)
    reply_iter = iter(ig_replies)
    monkeypatch.setattr(
        sweep.requests.Session,
        "get",
        lambda self, *a, **k: next(reply_iter),
    )
    return appmod.create_app().test_client()


# ---------------------------------------------------------------------------
# R1: Instagram username lookup & display through /api/username & stream
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "api_status,api_body",
    [
        (404, b'{"message":"User not found","status":"fail"}'),
        (429, b""),
        (200, b'{"data":{"user":null},"status":"ok"}'),
    ],
)
def test_r1_api_username_detects_instagram_with_clean_display_name_when_api_fails(
    monkeypatch, api_status, api_body
):
    html_body = (
        b"<html><head>"
        b'<meta property="og:title" content="NASA (&#064;nasa) &#x2022; Instagram photos and videos">'
        b'<meta property="og:image" content="https://scontent.cdninstagram.com/nasa.jpg">'
        b"<title>NASA (&#064;nasa) &#x2022; Instagram photos and videos</title>"
        b"</head><body></body></html>"
    )
    client = _setup_offline_username_app(
        monkeypatch,
        [
            _mock_stream_response(
                api_status,
                api_body,
                "https://i.instagram.com/api/v1/users/web_profile_info/?username=nasa",
            ),
            _mock_stream_response(200, html_body, "https://www.instagram.com/nasa/"),
        ],
    )

    resp = client.post("/api/username", json={"username": "nasa"})
    assert resp.status_code == 200
    body = resp.json
    profiles = body["results"]["profiles"]
    ig_profiles = [p for p in profiles if p["platform"] == "Instagram"]
    assert len(ig_profiles) == 1
    assert ig_profiles[0]["display_name"] == "NASA"
    assert "&#064;" not in ig_profiles[0]["display_name"]
    assert ig_profiles[0]["profile_pic_url"] == "https://scontent.cdninstagram.com/nasa.jpg"
    assert body["instagram_check"] == {"verdict": "found"}


def test_r1_api_username_stream_emits_clean_instagram_found_event(monkeypatch):
    html_body = (
        b"<html><head>"
        b'<meta property="og:title" content="NASA (&#064;nasa) &#x2022; Instagram photos and videos">'
        b'<meta property="og:image" content="https://scontent.cdninstagram.com/nasa.jpg">'
        b"<title>NASA (&#064;nasa) &#x2022; Instagram photos and videos</title>"
        b"</head><body></body></html>"
    )
    client = _setup_offline_username_app(
        monkeypatch,
        [
            _mock_stream_response(
                404,
                b"",
                "https://i.instagram.com/api/v1/users/web_profile_info/?username=nasa",
            ),
            _mock_stream_response(200, html_body, "https://www.instagram.com/nasa/"),
        ],
    )

    resp = client.post("/api/username/stream", json={"username": "nasa"})
    assert resp.status_code == 200
    events = [json.loads(line) for line in resp.get_data(as_text=True).splitlines() if line.strip()]
    found_ig = [
        e["result"]
        for e in events
        if e.get("type") == "found" and e["result"].get("platform") == "Instagram"
    ]
    assert len(found_ig) == 1
    assert found_ig[0]["display_name"] == "NASA"
    complete = next(e["data"] for e in events if e.get("type") == "complete")
    assert complete["instagram_check"] == {"verdict": "found"}


def test_r1_api_username_never_false_positives_on_nonexistent_instagram_handle(monkeypatch):
    handle = "zzqnope99123xqq"
    generic_shell = (
        f"<html><head><title>Instagram</title></head><body><script>{handle}</script></body></html>".encode()
    )
    control_shell = (
        b"<html><head><title>Instagram</title></head><body><script>abcdefghijkl_control_pad</script></body></html>"
    )
    client = _setup_offline_username_app(
        monkeypatch,
        [
            _mock_stream_response(404, b"", f"https://i.instagram.com/api/v1/users/web_profile_info/?username={handle}"),
            _mock_stream_response(200, generic_shell, f"https://www.instagram.com/{handle}/"),
            _mock_stream_response(200, control_shell, "https://www.instagram.com/abcdefghijkl/"),
            _mock_stream_response(429, b"", f"https://www.instagram.com/api/v1/users/web_profile_info/?username={handle}"),
            _mock_stream_response(200, generic_shell, f"https://www.instagram.com/{handle}/"),
            _mock_stream_response(200, generic_shell, f"https://www.instagram.com/{handle}/?hl=en"),
            _mock_stream_response(200, generic_shell, f"https://www.instagram.com/{handle}/?__a=1&__d=dis"),
            _mock_stream_response(200, generic_shell, f"https://m.instagram.com/{handle}/"),
        ],
    )

    resp = client.post("/api/username", json={"username": handle})
    assert resp.status_code == 200
    body = resp.json
    assert not any(p["platform"] == "Instagram" for p in body["results"]["profiles"])
    assert body["instagram_check"]["verdict"] != "found"


def test_r1_api_username_surfaces_unknown_when_instagram_login_walled(monkeypatch):
    handle = "nasa"
    login_wall = b"<html><head><title>Login &bull; Instagram</title></head></html>"
    client = _setup_offline_username_app(
        monkeypatch,
        [
            _mock_stream_response(429, b"", f"https://i.instagram.com/api/v1/users/web_profile_info/?username={handle}"),
            _mock_stream_response(200, login_wall, "https://www.instagram.com/accounts/login/"),
            _mock_stream_response(429, b"", f"https://www.instagram.com/api/v1/users/web_profile_info/?username={handle}"),
            _mock_stream_response(200, login_wall, "https://www.instagram.com/accounts/login/"),
            _mock_stream_response(200, login_wall, "https://www.instagram.com/accounts/login/"),
            _mock_stream_response(429, b"", f"https://www.instagram.com/{handle}/?__a=1&__d=dis"),
            _mock_stream_response(200, login_wall, "https://m.instagram.com/accounts/login/"),
        ],
    )

    resp = client.post("/api/username", json={"username": handle})
    assert resp.status_code == 200
    body = resp.json
    assert not any(p["platform"] == "Instagram" for p in body["results"]["profiles"])
    assert body["instagram_check"] == {"verdict": "unknown"}


# ---------------------------------------------------------------------------
# R3: Email-to-platform discovery, /api/email + /api/email/accounts + safety
# ---------------------------------------------------------------------------


def test_r3_catalogue_coverage_exceeds_150_with_no_duplicates_or_recovery():
    rows = registered_accounts.CATALOG["services"]
    assert len(rows) >= 150
    ids = [r["id"] for r in rows]
    assert len(ids) == len(set(ids))
    assert not ({r["id"] for r in SELECTED_SERVICES} & {r["id"] for r in NATIVE_SERVICES})
    assert all(not r["enabled"] for r in rows if r["method"] == "password recovery")


def test_r3_api_email_and_accounts_return_breaches_linked_platforms_and_handle_rate_limits(monkeypatch):
    monkeypatch.setattr(config, "RATE_LIMIT_ENABLED", False)
    monkeypatch.setattr(config, "SCAN_OFFLOAD_ENABLED", False)

    monkeypatch.setattr(EmailLookup, "analyze", lambda self, e: {"email": e, "domain": "example.com", "deliverable": True, "disposable": False})
    monkeypatch.setattr(
        EmailLookup,
        "breaches",
        lambda self, e: {"status": "ok", "checked": True, "breached": True, "count": 1, "sources": [{"name": "Adobe", "date": "2013"}]},
    )
    monkeypatch.setattr(
        EmailLookup,
        "darkweb",
        lambda self, e: {
            "status": "ok", "checked": True, "breached": True, "count": 1, "records_exposed": 10,
            "risk_label": "Medium", "risk_score": 45, "breaches": [{"name": "Adobe", "date": "2013"}],
            "timeline": [], "exposed_data": ["Passwords"], "password_strength": {},
        },
    )
    monkeypatch.setattr(
        EmailLookup,
        "github",
        lambda self, e: {
            "status": "found", "username": "alice-dev", "url": "https://github.com/alice-dev",
            "evidence": "Exact email on public GitHub profile",
        },
    )
    monkeypatch.setattr(EmailLookup, "gravatar", lambda self, e: {"status": "no_match", "exists": False, "accounts": []})
    monkeypatch.setattr(EmailLookup, "pgp", lambda self, e: {"status": "ok", "exists": False})

    monkeypatch.setattr(email_service, "enrich_email", lambda e: {"status": "ok", "profiles": [], "registrations": [], "sources": []})
    monkeypatch.setattr(email_service, "breach_details", lambda e: {"status": "skipped", "records": [], "checked": False, "breached": False})
    monkeypatch.setattr(email_service, "enrich_linkedin_public", lambda *a, **k: None)

    def fake_worker_run(args, **kwargs):
        assert "alice@example.com" not in str(args)
        assert json.loads(kwargs["input"])["email"] == "alice@example.com"
        rows = registered_accounts.baseline("no_signal")
        for row in rows:
            if row["id"] == "spotify":
                row.update(status="found", reason="Registration signal")
            elif row["id"] == "aboutme":
                row.update(status="rate_limited", reason="Provider rate-limited this check")
            elif row["id"] == "amazon":
                row.update(status="timeout", reason="Check timed out")
        return SimpleNamespace(returncode=0, stdout=json.dumps({"services": rows}))

    monkeypatch.setattr(registered_accounts, "scan_registered_accounts", _REAL_SCAN_REGISTERED_ACCOUNTS)
    monkeypatch.setattr(registered_accounts.subprocess, "run", fake_worker_run)
    monkeypatch.setattr(
        registered_accounts,
        "scan_native_checks",
        lambda e: [
            {
                "service": s["name"], "id": s["id"], "domain": s["domain"],
                "method": s["method"], "engine": s["engine"],
                "status": "found" if s["id"] == "canva" else "no_signal",
                "reason": "Native test signal",
            }
            for s in NATIVE_SERVICES
        ],
    )

    client = appmod.create_app().test_client()
    email_resp = client.post("/api/email", json={"email": "alice@example.com", "check_linked_accounts": True})
    assert email_resp.status_code == 200
    assert "no-store" in email_resp.headers["Cache-Control"]
    data = email_resp.json

    # Breaches remain intact alongside live linked platforms
    assert data["summary"]["breached"] is True
    assert data["summary"]["breach_count"] == 1
    assert data["registration_checks"].get("catalogue_count", 0) >= 150, data["registration_checks"]
    assert data["registration_checks"]["counts"]["rate_limited"] >= 1
    assert data["registration_checks"]["counts"]["timeout"] >= 1

    # Historical breach-only Adobe must NOT count as an active linked platform
    summary = data["platform_summary"]
    assert summary["counts"]["linked_platforms"] == 3  # GitHub + Spotify + Canva
    assert data["summary"]["linked_platforms_count"] == 3
    by_id = {p["id"]: p for p in summary["platforms"]}
    assert by_id["spotify"]["linked"] is True
    assert by_id["canva"]["linked"] is True
    assert by_id["github"]["linked"] is True
    assert by_id["adobe"]["linked"] is False
    assert by_id["adobe"]["historical"] is True
    assert by_id["adobe"]["historical_only"] is True

    # /api/email/accounts mirrors the same registration_checks + linked_services + platform_summary contract
    acct_resp = client.post("/api/email/accounts", json={"email": "alice@example.com"})
    assert acct_resp.status_code == 200
    acct = acct_resp.json
    assert acct["registration_checks"]["catalogue_count"] >= 150
    assert acct["platform_summary"]["counts"]["linked_platforms"] == 2  # Spotify + Canva
    assert acct["linked_services"]["count"] == 2


# ---------------------------------------------------------------------------
# R4: /api/enrich public allowlist & publish_username_study Python 3.9+ compat
# ---------------------------------------------------------------------------


def test_r4_enrich_public_allowlist_and_auth_boundary(monkeypatch):
    monkeypatch.setattr(config, "RATE_LIMIT_ENABLED", True)
    monkeypatch.setattr(config, "CACHE_ENABLED", False)
    monkeypatch.setattr(appmod, "_limiter", RateLimiter(50, 60))
    monkeypatch.setattr(appmod, "_public_enrich_limiter", RateLimiter(1, 60))

    html_429 = Mock(status_code=429, text="")
    sess_home = Mock(status_code=200, text="")
    api_ok = Mock(status_code=200)
    api_ok.json.return_value = {
        "data": {
            "user": {
                "username": "nasa",
                "full_name": "NASA",
                "biography": "Exploring space",
                "edge_followed_by": {"count": 100},
                "edge_follow": {"count": 10},
                "edge_owner_to_timeline_media": {"count": 5},
                "profile_pic_url_hd": "https://scontent.cdninstagram.com/nasa.jpg",
                "is_private": False,
                "is_verified": True,
            }
        }
    }
    sess = Mock(cookies={}, headers={})
    sess.get.side_effect = [sess_home, api_ok]
    monkeypatch.setattr(enrichment.requests, "get", Mock(return_value=html_429))
    monkeypatch.setattr(enrichment.requests, "Session", Mock(return_value=sess))
    monkeypatch.setattr(enrichment.time, "sleep", lambda *_: None)

    client = appmod.create_app().test_client()
    ok = client.post("/api/enrich", json={"platform": "Instagram", "username": "nasa"})
    assert ok.status_code == 200
    assert ok.json["profile"]["display_name"] == "NASA"

    limited = client.post("/api/enrich", json={"platform": "Instagram", "username": "nasa"})
    assert limited.status_code == 429
    assert limited.json["code"] == "rate_limited"

    denied = client.post("/api/enrich", json={"platform": "GitHub", "username": "octocat"})
    assert denied.status_code == 401
    assert denied.json["code"] == "sign_in_required"


def test_r4_publish_username_study_compiles_on_current_python_and_renders_html():
    script_path = BACKEND_ROOT / "tools" / "publish_username_study.py"
    py_compile.compile(str(script_path), doraise=True)

    tools_dir = str(BACKEND_ROOT / "tools")
    if tools_dir not in sys.path:
        sys.path.insert(0, tools_dir)
    import publish_username_study  # noqa: E402

    study_path = BACKEND_ROOT.parent / "frontend" / "assets" / "downloads" / publish_username_study.EVIDENCE / "study.json"
    study = json.loads(study_path.read_text(encoding="utf-8"))
    html_out = publish_username_study.render(study)
    assert '<th scope="row">' in html_out
