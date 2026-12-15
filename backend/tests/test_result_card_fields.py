"""What a result card shows beyond the finding itself.

A card puts a profile picture and a category colour next to "Account found".
The picture therefore has to be the account's own, never a share banner or a
stock silhouette, and the text has to arrive readable.
"""
import io
import os
import sys

import pytest
import requests

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import services.search as search  # noqa: E402
from core.netguard import page_encoding  # noqa: E402
from modules import enrichment, username_checker  # noqa: E402

REAL = "https://avatars.githubusercontent.com/u/848102?v=4"


def page(body: bytes, content_type: str = "text/html", url: str = "https://soundcloud.com/nasa"):
    """A reply as requests builds it, including its Latin-1 guess for HTML."""
    reply = requests.Response()
    reply.status_code, reply.url = 200, url
    reply.headers["Content-Type"] = content_type
    reply.encoding = requests.utils.get_encoding_from_headers(reply.headers)
    reply.raw = io.BytesIO(body)
    return reply


@pytest.mark.parametrize("picture, kept", [
    (REAL, True),
    ("https://i.pinimg.com/280x280_RS/37/a1/75/37a1.jpg", True),
    ("https://github.com/opengraph.png", False),
    ("https://mastodon.social/avatars/original/missing.png", False),
    ("https://dev-to-uploads.s3.amazonaws.com/uploads/articles/3otvb2z646.jpg", False),
    ("javascript:alert(1)", False),
    ("", False),
])
def test_only_a_real_profile_picture_reaches_the_card(picture, kept):
    result = {"platform": "GitHub", "profile_pic_url": picture}
    search._dress_for_card(result)
    assert result.get("profile_pic_url") == (picture if kept else None)


def test_a_card_gets_its_category_and_a_known_one_is_kept():
    for platform, given, expected in (("GitHub", None, "Developer"), ("Twitter / X", None, "Social"),
                                      ("Inkitt", "Blogging", "Blogging"), ("No Such Site", None, None)):
        result = {"platform": platform, **({"platform_category": given} if given else {})}
        search._dress_for_card(result)
        assert result.get("platform_category") == expected, platform


def test_every_quick_scan_platform_has_a_category():
    missing = [name for name, *_ in username_checker.PLATFORMS if not username_checker.platform_category(name)]
    assert missing == []


def test_quick_scan_events_and_report_share_the_same_card_fields(monkeypatch):
    class Checker:
        def __init__(self, *a, **kw):
            self.all_results = []

        def scan(self, username, callback=None, deep=False):
            hits = [{"platform": name, "url": url, "username": username, "exists": True, "status_code": 200,
                     "confidence": "high", "profile_pic_url": picture, "source": "username_check"}
                    for name, url, picture in (
                        ("GitHub", f"https://github.com/{username}", REAL),
                        ("Gist", f"https://gist.github.com/{username}", "https://github.com/opengraph.png"))]
            callback(module="Username Check", message="[2/2] Gist, found", progress=100, results=hits)
            self.all_results = hits
            return hits

    monkeypatch.setattr(search, "UsernameChecker", Checker)
    monkeypatch.setattr(search, "_enrich_profiles", lambda *a, **k: None)
    monkeypatch.setattr(search, "_code_exposure", lambda *a, **k: [])
    monkeypatch.setattr(search, "_has_google", lambda: False)
    events = list(search.stream_username("nasa"))
    live = {e["result"]["platform"]: e["result"] for e in events if e["type"] == "found"}
    report = next(e for e in events if e["type"] == "complete")["data"]
    final = {r["platform"]: r for r in report["results"]["profiles"]}
    for cards in (live, final):
        assert cards["GitHub"]["profile_pic_url"] == REAL
        assert "profile_pic_url" not in cards["Gist"]
        assert {c["platform_category"] for c in cards.values()} == {"Developer"}
        assert {c["username"] for c in cards.values()} == {"nasa"}


def test_a_page_that_names_no_charset_is_read_as_utf8():
    text = "Hello, we\u2019re NASA \u2014 NASA\u3078"
    assert page(b"").encoding == "ISO-8859-1"  # the guess this replaces
    assert page_encoding(page(b"")) == "utf-8"
    assert page_encoding(page(b"", "text/html; charset=windows-1251")) == "windows-1251"
    assert page_encoding(object()) == "utf-8"

    html = f'<html><head><meta property="og:description" content="{text}"></head></html>'.encode()
    reply = page(html)
    assert enrichment._parse_ig_meta_tags(enrichment._page_head(reply, 2_000_000, 6))["og:description"] == text


def test_quick_scan_text_is_not_garbled(monkeypatch):
    html = ('<html><head><title>nasa | SoundCloud</title>'
            '<meta property="og:title" content="nasa">'
            '<meta property="og:url" content="https://soundcloud.com/nasa">'
            '<meta property="og:description" content="Hello, we\u2019re NASA. You may have seen our rockets."></head></html>').encode()
    monkeypatch.setattr(username_checker.requests, "get", lambda *a, **k: page(html))
    monkeypatch.setattr(username_checker.UsernameChecker, "_confirm_with_sweep", lambda *a, **k: None)
    hit = username_checker.UsernameChecker(delay=0)._check_platform("SoundCloud", "https://soundcloud.com/nasa", 200, "nasa")
    assert hit["exists"] and hit["bio"].startswith("Hello, we\u2019re NASA")


def test_a_long_page_is_read_short_instead_of_losing_its_picture(monkeypatch):
    """YouTube's channel page is about 2 MB, right at the cap."""
    tags = b'<html><head><meta property="og:image" content="https://yt3.googleusercontent.com/nasa=s900">'
    reply = page(tags + b"x" * 3_000_000, "text/html; charset=utf-8")
    chunks, sizes = reply.iter_content, []
    reply.iter_content = lambda size: (sizes.append(len(chunk)) or chunk for chunk in chunks(size))
    monkeypatch.setattr(enrichment, "safe_get", lambda *a, **k: reply)
    monkeypatch.setattr(enrichment, "_download_image", lambda *a, **k: b"")
    found = enrichment._enrich_from_og_tags("https://www.youtube.com/@nasa")
    assert found["profile_pic_url"] == "https://yt3.googleusercontent.com/nasa=s900"
    assert 2_000_000 <= sum(sizes) <= 2_000_000 + 16_384
    assert reply.raw.closed


def test_a_slow_page_stops_at_its_deadline(monkeypatch):
    reply = page(b"x" * 100_000)
    ticks = iter([0, 1, 9])
    monkeypatch.setattr(enrichment.time, "monotonic", lambda: next(ticks))
    assert len(enrichment._page_head(reply, 2_000_000, 6)) == 2 * 16_384
