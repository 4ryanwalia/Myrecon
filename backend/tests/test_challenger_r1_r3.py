"""Challenger R1 & R3 regression tests for reproducible backend bugs."""
import sys
from pathlib import Path
from unittest.mock import Mock

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).parents[1]))

from modules import email_native_checks as native
from modules import enrichment, sweep, username_checker

INSTAGRAM = next(p for p in sweep.CATALOGUE if p["name"] == "Instagram")


def _reply(status, body=b"", url="https://www.instagram.com/x/"):
    resp = Mock(status_code=status, encoding="utf-8", url=url)
    resp.__enter__ = Mock(return_value=resp)
    resp.__exit__ = Mock(return_value=False)
    resp.iter_content.return_value = iter([body])
    return resp


def test_microsoft_federated_domain_does_not_false_positive_nonexistent_email(monkeypatch):
    """Federated Entra ID domains (DomainType=4 / FederationRedirectUrl) return
    IfExistsResult=0 for EVERY address at that domain (reproduced live on
    zzq9988112233nonexistent@example.com and @spotify.com). Must not report 'found'.
    """
    real_client = httpx.AsyncClient
    monkeypatch.setattr(native, "_resolve_ips", lambda host: ["93.184.216.34"])

    def federated_transport(request):
        if request.url.host == "login.microsoftonline.com":
            return httpx.Response(200, json={
                "Username": "zzq9988112233nonexistent@example.com",
                "IfExistsResult": 0,
                "EstsProperties": {"DomainType": 4},
                "Credentials": {
                    "PrefCredential": 4,
                    "FederationRedirectUrl": "https://sts.microsoftonline.com/Trust/2005/UsernameMixed?username=zzq9988112233nonexistent%40example.com",
                },
            })
        return httpx.Response(500)

    monkeypatch.setattr(native.httpx, "AsyncClient", lambda **kwargs: real_client(
        transport=httpx.MockTransport(federated_transport), **kwargs))
    rows = native.scan_native_checks("zzq9988112233nonexistent@example.com", budget_seconds=5.0)
    ms = next(r for r in rows if r["id"] == "microsoft")
    assert ms["status"] != "found"


def test_instagram_apostrophe_in_og_title_preserves_match_and_display_name():
    page_og_only = (
        b'<html><head>'
        b'<meta property="og:title" content="O\'Reilly (@oreilly) &#x2022; Instagram photos and videos">'
        b'<title>Instagram</title>'
        b'</head><body></body></html>'
    )
    s1 = sweep.Sweep("oreilly")
    s1.session.get = Mock(side_effect=[
        _reply(404, b"", url=INSTAGRAM["api"].replace("{username}", "oreilly")),
        _reply(200, page_og_only, url="https://www.instagram.com/oreilly/"),
        _reply(200, b"<html><head><title>Instagram</title></head></html>", url="https://www.instagram.com/abcdefghijkl/"),
        _reply(429, b""),
        _reply(429, b""),
        _reply(429, b""),
        _reply(429, b""),
        _reply(429, b""),
    ])
    res1 = s1.probe(INSTAGRAM)
    s1.session.close()
    assert res1["verdict"] == "found"
    assert res1["display_name"] == "O'Reilly"

    page_both = (
        b'<html><head>'
        b'<meta property="og:title" content="McDonald\'s (@mcdonalds) &#x2022; Instagram photos and videos">'
        b'<title>McDonald\'s (@mcdonalds) &#x2022; Instagram photos and videos</title>'
        b'</head><body></body></html>'
    )
    s2 = sweep.Sweep("mcdonalds")
    s2.session.get = Mock(side_effect=[
        _reply(404, b"", url=INSTAGRAM["api"].replace("{username}", "mcdonalds")),
        _reply(200, page_both, url="https://www.instagram.com/mcdonalds/"),
    ])
    res2 = s2.probe(INSTAGRAM)
    s2.session.close()
    assert res2["verdict"] == "found"
    assert res2["display_name"] == "McDonald's"


def test_username_checker_and_enrichment_parse_apostrophe_meta_content():
    html_doc = (
        '<meta property="og:title" content="O\'Reilly (@oreilly) • Instagram photos and videos">'
        '<meta property="og:description" content="10 Followers, 5 Following, 1 Posts - O\'Reilly (@oreilly) on Instagram: &quot;Books&quot;">'
    )
    meta_uc = username_checker.parse_meta(html_doc)
    assert meta_uc["og:title"] == "O'Reilly (@oreilly) • Instagram photos and videos"
    assert "Followers" in meta_uc["og:description"]

    meta_en = enrichment._parse_ig_meta_tags(html_doc)
    assert meta_en["og:title"] == "O'Reilly (@oreilly) • Instagram photos and videos"
    assert "Followers" in meta_en["og:description"]


@pytest.mark.parametrize("html_bytes", [
    b'<html><head><meta content="NASA (@nasa) &#x2022; Instagram" property="og:title"><title>Instagram</title></head></html>',
    b'<html><head><title>NASA (&#x40;nasa) &#x2022; Instagram</title></head></html>',
    b'<html><head><title>NASA (\\u0040nasa) &#x2022; Instagram</title></head></html>',
])
def test_instagram_reversed_og_title_attributes_and_hex_or_unicode_at_entity(html_bytes):
    s = sweep.Sweep("nasa")
    s.session.get = Mock(side_effect=[
        _reply(404, b"", url=INSTAGRAM["api"].replace("{username}", "nasa")),
        _reply(200, html_bytes, url="https://www.instagram.com/nasa/"),
        _reply(200, b"<html><head><title>Instagram</title></head></html>", url="https://www.instagram.com/abcdefghijkl/"),
        _reply(429, b""),
        _reply(429, b""),
        _reply(429, b""),
        _reply(429, b""),
        _reply(429, b""),
    ])
    res = s.probe(INSTAGRAM)
    s.session.close()
    assert res["verdict"] == "found"
    assert res["display_name"] == "NASA"


def test_merge_registration_services_deduplicates_subdomain_and_alt_tld_services():
    """Holehe uses domains like en.gravatar.com and protonmail.ch whose
    _service_key differs from _service_key('Gravatar') / _service_key('ProtonMail').
    _merge_registration_services must not emit duplicate rows for the same service.
    """
    from modules.email_lookup import _linked_services, _merge_registration_services

    base = _linked_services(
        {"exists": True, "profile_url": "https://gravatar.com/alice", "accounts": []},
        None,
        {},
        {"sources": [{"name": "ProtonMail", "date": "2020"}]},
        {},
        {},
    )
    merged = _merge_registration_services(
        base,
        {
            "services": [
                {"service": "Gravatar", "id": "gravatar", "domain": "en.gravatar.com",
                 "status": "found", "reason": "Registration signal"},
                {"service": "Protonmail", "id": "protonmail", "domain": "protonmail.ch",
                 "status": "found", "reason": "Registration signal"},
            ]
        },
    )
    names = [row["service"].lower() for row in merged["services"]]
    assert names.count("gravatar") == 1, merged["services"]
    assert names.count("protonmail") == 1, merged["services"]
    assert merged["count"] == 2


def test_enrichment_instagram_at_sign_in_display_name_and_null_data_envelope(monkeypatch):
    """Instagram display names containing '@' must not be truncated at the first '@',
    and Step 2 web_profile_info returning {'data': null} must not raise AttributeError.
    """
    data = {}
    enrichment._extract_ig_data_from_meta(
        {"og:title": "Team @HQ (@teamhq) \u2022 Instagram photos and videos"},
        data,
    )
    assert data.get("display_name") == "Team @HQ"

    html_shell = Mock(status_code=200, text="<html><head><title>Instagram</title></head></html>")
    sess_home = Mock(status_code=200, text="")
    api_null = Mock(status_code=200)
    api_null.json.return_value = {"data": None, "status": "ok"}
    sess = Mock(cookies={}, headers={})
    sess.get.side_effect = [sess_home, api_null]
    monkeypatch.setattr(enrichment.requests, "get", Mock(return_value=html_shell))
    monkeypatch.setattr(enrichment.requests, "Session", Mock(return_value=sess))
    monkeypatch.setattr(enrichment.time, "sleep", lambda *_: None)

    out = enrichment._enrich_instagram("zzqnope99123xqq")
    assert out.get("error") == "Account not found"


@pytest.mark.parametrize(
    "platform,html_doc,expected_name,expected_bio",
    [
        (
            "Pinterest",
            '<meta property="og:title" content="O&#x27;Reilly (@oreilly) - Profile | Pinterest">'
            '<meta property="og:description" content="Books &amp; code">',
            "O'Reilly",
            "Books & code",
        ),
        (
            "TikTok",
            '<meta property="og:title" content="O&#x27;Reilly (@oreilly) | TikTok">'
            '<meta property="og:description" content="10 Followers, 20 Likes. Books &amp; code">',
            "O'Reilly",
            "Books & code",
        ),
    ],
)
def test_public_enrich_platforms_unescape_html_entities(monkeypatch, platform, html_doc, expected_name, expected_bio):
    """PUBLIC_ENRICH_PLATFORMS (Pinterest, TikTok) must decode HTML entities in meta tags."""
    import app as appmod
    import config

    monkeypatch.setattr(config, "RATE_LIMIT_ENABLED", False)
    monkeypatch.setattr(config, "CACHE_ENABLED", False)
    monkeypatch.setattr(enrichment.requests, "get", Mock(return_value=Mock(status_code=200, text=html_doc)))

    client = appmod.create_app().test_client()
    resp = client.post("/api/enrich", json={"platform": platform, "username": "oreilly"})
    assert resp.status_code == 200
    profile = resp.json["profile"]
    assert profile.get("display_name") == expected_name
    assert profile.get("bio") == expected_bio

