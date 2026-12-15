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
from core.netguard import page_encoding, page_title  # noqa: E402
from modules import enrichment, username_checker  # noqa: E402

REAL = "https://avatars.githubusercontent.com/u/848102?v=4"
SNAP_PHOTO = "https://cf-st.sc-cdn.net/aps/bolt/aHR0cHM6Ly9jZi1zdC5zYy1jZG4ubmV0L2QvUVg2VHZkaDBHNUMzcXVidWhWaTJh._RS90,90_FMjpeg"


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
    ("https://media.licdn.com/dms/image/v2/D4E03/profile-displayphoto-shrink_200_200/0/1.jpg", True),
    ("https://static.licdn.com/aero-v1/sc/h/1c5u578iilxfi4m4dvc4q810q", False),
    (SNAP_PHOTO, True),
    ("https://www.snapchat.com/@github/preview/facebook.jpg", False),
    ("https://cf-st.sc-cdn.net/aps/bolt/aHR0cHM6Ly9jZi1zdC5zYy1jZG4ubmV0L2QvWW1tSUZkY2JlZTNrZVl5bVlQbEpxP2JvPQ._RS90,90_FMpng", False),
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


ICON = '<svg viewBox="0 0 24 24"><title id="i">Watch Snapchat Spotlight videos</title><path d="M0 0"/></svg>'


@pytest.mark.parametrize("html, title", [
    ("<head><title>NASA &amp; friends</title></head>" + ICON, "NASA & friends"),
    (ICON + "<title>NASA</title>", "NASA"),
    ('<svg class="sprite"/><title>NASA</title>', "NASA"),
    ("<script>var i='" + ICON.replace("</svg>", "<\\/svg>") + "'</script><title>NASA</title>", "NASA"),
    (ICON, ""),
    (ICON[:ICON.index("<path")], ""),  # the page was cut in the middle of an icon
    ("", ""),
])
def test_an_icon_label_is_never_the_page_title(html, title):
    assert page_title(html) == title


def _check(monkeypatch, platform, url, html):
    monkeypatch.setattr(username_checker.requests, "get", lambda *a, **k: page(html.encode(), url=url))
    monkeypatch.setattr(username_checker.UsernameChecker, "_confirm_with_sweep", lambda *a, **k: None)
    return username_checker.UsernameChecker(delay=0)._check_platform(platform, url, 200, "nasa")


def test_a_card_reads_the_tags_far_down_the_page_but_the_verdict_does_not(monkeypatch):
    """Snapchat's tags start at about 265,000 characters, after its menu icons."""
    share = '<meta property="og:image" content="https://www.snapchat.com/@nasa/preview/facebook.jpg">'
    far = "x" * 260_000 + '<title>NASA (@nasa) | Snapchat Stories</title><meta property="og:title" content="NASA on Snapchat">' + share
    url = "https://www.snapchat.com/add/nasa"
    bare = _check(monkeypatch, "Snapchat", url, "<html><body>" + ICON)
    ordinary = _check(monkeypatch, "Snapchat", url, "<html><body>" + ICON + far)
    public = _check(monkeypatch, "Snapchat", url, "<html><body>" + ICON + far
                    + r'<script>push("{\"profilePictureUrl\":\"' + SNAP_PHOTO + r'\",\"x\":1}")</script>')
    assert "display_name" not in bare
    assert ordinary["display_name"] == public["display_name"] == "NASA on Snapchat"
    # The share image is a scan code, so without a photo of its own there is none.
    assert "profile_pic_url" not in ordinary
    assert public["profile_pic_url"] == SNAP_PHOTO
    for hit in (ordinary, public):
        assert (hit["confidence"], hit["match_score"]) == (bare["confidence"], bare["match_score"])

    monkeypatch.setattr(enrichment, "safe_get", lambda *a, **k: page(("<html><head>" + share + "</head>").encode()))
    monkeypatch.setattr(enrichment, "_download_image", lambda *a, **k: b"")
    enrichment.ProfileEnricher(delay=0).enrich(public)
    assert public["profile_pic_url"] == SNAP_PHOTO  # the later lookup keeps it


def test_the_start_of_the_page_still_wins_over_the_rest(monkeypatch):
    """GitHub calls a person "spez - Overview" in the tag further down."""
    hit = _check(monkeypatch, "GitHub", "https://github.com/nasa",
                 "<html><head><title>nasa (Space Agency) \u00b7 GitHub</title></head>" + "x" * 30_000
                 + f'<meta property="og:title" content="nasa - Overview"><meta property="og:image" content="{REAL}">')
    assert hit["display_name"] == "nasa (Space Agency) \u00b7 GitHub"
    assert hit["profile_pic_url"] == REAL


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
