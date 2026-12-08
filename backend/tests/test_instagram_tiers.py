"""Instagram must reach the user in every tier, and never on weak evidence.

Offline: the sweep probe is stubbed, so these pin the mapping and the guest
preview rules rather than Instagram's live behaviour.
"""

import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import app as app_module  # noqa: E402
from modules import sweep  # noqa: E402
from modules.username_checker import UsernameChecker  # noqa: E402

URL = "https://www.instagram.com/{}/"


def _stub_probe(monkeypatch, verdict, status=200, reason="", **extra):
    def probe(self, platform):
        assert platform["name"] == "Instagram"
        return {"verdict": verdict, "status_code": status, "reason": reason,
                "confidence": "high", "profile_pic_url": None, "display_name": None, **extra}
    monkeypatch.setattr(sweep.Sweep, "probe", probe)


def _check(handle):
    return UsernameChecker()._check_platform("Instagram", URL.format(handle), 200, handle)


def test_quick_tier_reports_instagram_found_by_the_sweep_probe(monkeypatch):
    _stub_probe(monkeypatch, sweep.FOUND, display_name="NASA (&#064;nasa) &#x2022; Instagram",
                profile_pic_url="https://scontent.cdninstagram.com/nasa.jpg")
    r = _check("nasa")
    assert r["exists"] is True and r["confidence"] == "high"
    assert r["display_name"] == "NASA (@nasa) • Instagram"
    assert r["profile_pic_url"].endswith("nasa.jpg")


@pytest.mark.parametrize("reason", ["this platform shows the same page for any handle",
                                    "redirected to a login page"])
def test_quick_tier_keeps_an_unreadable_instagram_unknown(monkeypatch, reason):
    # The old scoring called the logged-out shell "possible" and a login
    # bounce "no account". Both are unknown.
    _stub_probe(monkeypatch, sweep.UNKNOWN, reason=reason)
    r = _check("zxqvbnmlkjhg")
    assert r["exists"] is False and r.get("match_score") is None
    assert r["reason"] == reason


def test_quick_tier_reports_instagram_absent_only_on_negative_evidence(monkeypatch):
    _stub_probe(monkeypatch, sweep.NOT_FOUND, status=404, reason="no such account")
    r = _check("zxqvbnmlkjhg")
    assert r["exists"] is False and r["status_code"] == 404 and r["match_score"] == -10


def _card(name):
    return {"platform": name, "url": f"https://{name.lower()}.example/h",
            "category": "profile", "confidence": "high"}


def test_guest_preview_always_shows_a_found_instagram():
    free = ["TikTok", "Flickr", "GitHub", "Reddit", "Twitch"]
    cards = [_card(n) for n in free] + [_card("Hidden"), _card("Instagram")]
    data = {"status": "ok", "query": {"username": "h"}, "summary": {},
            "results": {"profiles": cards, "documents": [], "mentions": []},
            "platform_checks": [{"platform": "Instagram", "verdict": "found", "url": "x"}]}
    # Live scan order: Instagram answered last, after the free cards.
    seen, visible = set(), []
    events = [app_module._guest_quick_event({"type": "found", "result": c}, seen, visible)
              for c in cards]
    assert events[6]["type"] == "found" and events[6]["result"]["platform"] == "Instagram"
    assert events[5]["type"] == "found_locked"
    shown = app_module._guest_quick_preview(data, visible)
    names = [c["platform"] for c in shown["results"]["profiles"]]
    assert names == free + ["Instagram"]
    assert shown["guest_preview"]["hidden_cards"] == 1
    assert shown["instagram_check"] == {"verdict": "found"}
    assert "hidden.example" not in str(shown)


def test_guest_slots_go_to_confirmed_profiles_before_weak_ones():
    weak = [dict(_card(f"Weak{i}"), confidence="low") for i in range(4)]
    strong = [_card(f"Strong{i}") for i in range(4)]
    cards = weak[:2] + strong[:2] + weak[2:] + strong[2:]
    data = {"results": {"profiles": cards}}
    # Live: a weak echo is neither shown nor counted as a locked result.
    seen, visible = set(), []
    events = [app_module._guest_quick_event({"type": "found", "result": c}, seen, visible)
              for c in cards]
    assert [e and e["type"] for e in events] == [None, None, "found", "found", None, None, "found", "found"]
    # Final: weak cards are only an "unconfirmed" count, never findings.
    shown = app_module._guest_quick_preview(data, visible)
    names = [c["platform"] for c in shown["results"]["profiles"]]
    assert names == ["Strong0", "Strong1", "Strong2", "Strong3"]
    assert shown["guest_preview"]["hidden_cards"] == 0
    assert shown["guest_preview"]["unconfirmed"] == 4
    assert shown["summary"]["total"] == 4
    # Cached/non-stream path ranks the same way.
    cached = app_module._guest_quick_preview(data)
    assert [c["platform"] for c in cached["results"]["profiles"]] == names
    assert "weak0.example" not in str(shown) and "weak0.example" not in str(cached)


def test_guest_preview_passes_only_the_instagram_verdict():
    data = {"results": {"profiles": [_card(n) for n in "ABCDEF"]},
            "platform_checks": [{"platform": "Instagram", "verdict": "unknown",
                                 "url": "https://www.instagram.com/h/", "reason": "secret"}]}
    shown = app_module._guest_quick_preview(data)
    assert [c["platform"] for c in shown["results"]["profiles"]] == list("ABCDE")
    assert shown["instagram_check"] == {"verdict": "unknown"}
    assert app_module._guest_quick_preview({"results": {}})["instagram_check"] is None


def test_a_handle_with_only_echo_pages_shows_no_locked_findings():
    # Measured 24 Nov 2026: an impossible handle gets ~15 "low" echo pages on Quick.
    cards = [dict(_card(f"Echo{i}"), confidence="low") for i in range(15)]
    seen, visible = set(), []
    events = [app_module._guest_quick_event({"type": "found", "result": c}, seen, visible)
              for c in cards]
    assert events == [None] * 15
    shown = app_module._guest_quick_preview({"results": {"profiles": cards}}, visible)
    assert shown["guest_preview"] == {"visible_cards": 0, "hidden_cards": 0,
                                      "unconfirmed": 15, "requires_sign_in": True}
    assert shown["summary"]["total"] == 0
    assert "echo0.example" not in str(shown)


def test_quick_tier_clean_display_name_when_api_returns_404(monkeypatch):
    from unittest.mock import Mock

    def make_resp(status, body, url):
        resp = Mock(status_code=status, encoding="utf-8", url=url)
        resp.__enter__ = Mock(return_value=resp)
        resp.__exit__ = Mock(return_value=False)
        resp.iter_content.return_value = iter([body])
        return resp

    html_body = (
        b'<html><head>'
        b'<meta property="og:title" content="NASA (&#064;nasa) &#x2022; Instagram photos and videos">'
        b'<meta property="og:image" content="https://scontent.cdninstagram.com/nasa.jpg">'
        b'<title>NASA (&#064;nasa) &#x2022; Instagram photos and videos</title>'
        b'</head><body></body></html>'
    )
    replies = iter([
        make_resp(404, b"", "https://i.instagram.com/api/v1/users/web_profile_info/?username=nasa"),
        make_resp(200, html_body, "https://www.instagram.com/nasa/"),
    ])
    monkeypatch.setattr(sweep.requests.Session, "get", lambda self, *a, **k: next(replies))

    r = _check("nasa")
    assert r["exists"] is True
    assert r["confidence"] == "high"
    assert r["display_name"] == "NASA"
    assert r["profile_pic_url"] == "https://scontent.cdninstagram.com/nasa.jpg"


def test_extract_metadata_cleans_instagram_og_title():
    from modules.username_checker import extract_metadata

    result = {"platform": "Instagram", "url": "https://www.instagram.com/nasa/"}
    extract_metadata(result, {"og:title": "NASA (@nasa) • Instagram photos and videos"})
    assert result["display_name"] == "NASA"


def test_enrich_instagram_clears_prior_429_error_when_fallback_succeeds(monkeypatch):
    from unittest.mock import Mock
    from modules import enrichment

    html_resp = Mock(status_code=429, text="")
    sess_home = Mock(status_code=200, text="")
    api_resp = Mock(status_code=200)
    api_resp.json.return_value = {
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
    sess = Mock()
    sess.cookies = {}
    sess.headers = {}
    sess.get.side_effect = [sess_home, api_resp]
    monkeypatch.setattr(enrichment.requests, "get", Mock(return_value=html_resp))
    monkeypatch.setattr(enrichment.requests, "Session", Mock(return_value=sess))
    monkeypatch.setattr(enrichment.time, "sleep", lambda *_: None)

    out = enrichment._enrich_instagram("nasa")
    assert out["display_name"] == "NASA"
    assert out["bio"] == "Exploring space"
    assert "error" not in out


def test_enrich_instagram_short_shell_is_unknown_not_not_found():
    from modules import enrichment

    assert enrichment._detect_ig_account_status("<html><title>Instagram</title></html>", {}) == "unknown"
