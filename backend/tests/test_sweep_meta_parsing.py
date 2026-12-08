"""Meta-tag reading in the sweep must stay linear on large pages.

A lazy DOTALL `content="(.*?)"` inside one big `<meta ...>` regex froze every
username scan on YouTube's 2 MB channel page (2026-12-08): the scan sat at
49/50 forever because one probe never returned.
"""
import time

from modules import sweep


def test_meta_values_reads_both_attribute_orders_and_quotes():
    raw = ("<meta property=\"og:title\" content=\"NASA's > page\">"
           "<meta content='https://x.test/a.png' name='twitter:image'>"
           "<meta property=profile:username content=nasa>")
    values = sweep._meta_values(raw, ("og:title", "twitter:image", "profile:username"))
    assert values == {"og:title": "NASA's > page", "twitter:image": "https://x.test/a.png",
                      "profile:username": "nasa"}


def test_first_value_wins_and_missing_key_is_absent():
    raw = '<meta property="og:title" content="first"><meta property="og:title" content="second">'
    assert sweep._og_title_in(raw) == "first"
    assert sweep._og_title_in("<html><title>x</title></html>") == ""


def test_large_page_with_many_unmatched_meta_tags_is_fast():
    # Thousands of meta tags with content= but no wanted key, and stray quotes,
    # the shape that made the old pattern quadratic.
    chunk = '<meta name="x-%d" content="value with \' quote">' + "a" * 200 + '"'
    raw = "".join(chunk % i for i in range(8000))
    assert len(raw) > 1_500_000
    started = time.perf_counter()
    assert sweep._meta_values(raw, ("profile:username", "og:image", "og:title")) == {}
    assert sweep._avatar_from(raw, "https://example.com/") is None
    assert time.perf_counter() - started < 2.0
