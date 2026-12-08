"""Instagram alternate-address fallback: evidence rules, never a block as absence."""
import sys
from pathlib import Path
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).parents[1]))
from modules.sweep import CATALOGUE, Sweep

INSTAGRAM = next(p for p in CATALOGUE if p["name"] == "Instagram")


def reply(status, body=b"", url="https://www.instagram.com/x/"):
    response = Mock(status_code=status, encoding="utf-8", url=url)
    response.__enter__ = Mock(return_value=response)
    response.__exit__ = Mock(return_value=False)
    response.iter_content.return_value = iter([body])
    return response


def sweep_with(handle, replies):
    sweep = Sweep(handle)
    sweep._probe_one = Mock(return_value=sweep._hit(INSTAGRAM, "unknown", "u", 429, "unverified", "blocked"))
    sweep.session.get = Mock(side_effect=list(replies))
    return sweep


def test_blocked_main_probe_found_through_profile_page_title():
    page = b'<title>NASA (&#064;nasa) &#x2022; Instagram photos and videos</title>'
    sweep = sweep_with("nasa", [reply(429), reply(200, page)])
    result = sweep.probe(INSTAGRAM)
    assert result["verdict"] == "found"
    assert result["display_name"] == "NASA"
    assert sweep.session.get.call_args.kwargs["headers"]["User-Agent"].startswith("MyRecon/")


def test_json_profile_object_with_this_username_is_found():
    body = b'{"data":{"user":{"username":"nasa","full_name":"NASA","edge_followed_by":{"count":1}}},"status":"ok"}'
    result = sweep_with("nasa", [reply(200, body)]).probe(INSTAGRAM)
    assert result["verdict"] == "found"
    assert result["display_name"] == "NASA"


def test_only_explicit_user_null_reads_as_absent():
    result = sweep_with("qzxwvkjhgf", [reply(200, b'{"data":{"user":null},"status":"ok"}')]).probe(INSTAGRAM)
    assert result["verdict"] == "not_found"


def test_shells_walls_and_blocks_stay_unknown():
    shell = b"<title>Instagram</title><script>qzxwvkjhgf</script>"
    replies = [reply(401), reply(200, shell),
               reply(200, b"<title>Login</title>", url="https://www.instagram.com/accounts/login/"),
               reply(200, b'{"user": null}'), reply(500)]
    result = sweep_with("qzxwvkjhgf", replies).probe(INSTAGRAM)
    assert result["verdict"] == "unknown"
    assert result["reason_code"] == "blocked"


def test_other_platforms_never_use_the_fallback():
    github = next(p for p in CATALOGUE if p["name"] == "GitHub")
    sweep = Sweep("nasa")
    sweep._probe_one = Mock(return_value=sweep._hit(github, "unknown", "u", 429, "unverified", "blocked"))
    sweep.session.get = Mock()
    assert sweep.probe(github)["verdict"] == "unknown"
    sweep.session.get.assert_not_called()


import pytest
from modules.sweep import PEEK_LIMITS


@pytest.mark.parametrize("status,body", [
    (404, b'{"message":"User not found","status":"fail"}'),
    (410, b""),
    (429, b""),
    (401, b'{"message":"Please wait a few minutes","status":"fail"}'),
    (403, b""),
    (200, b'{"data":{"user":null},"status":"ok"}'),
    (200, b'{"data":{"user":{}},"status":"ok"}'),
    (200, b'{"data":{"user":{"username":"other","full_name":"Other"}}}'),
    (200, b"not-json"),
])
def test_primary_instagram_api_never_returns_not_found(status, body):
    sweep = Sweep("nasa")
    sweep.session.get = Mock(return_value=reply(status, body, url=INSTAGRAM["api"].replace("{username}", "nasa")))
    assert sweep._probe_api(INSTAGRAM, "nasa") is None
    sweep.session.close()


def test_primary_instagram_api_accepts_case_insensitive_matching_user():
    payload = b'{"data":{"user":{"username":"NASA","full_name":"NASA &amp; Space","profile_pic_url_hd":"https://scontent.cdninstagram.com/nasa.jpg"}},"status":"ok"}'
    sweep = Sweep("nasa")
    sweep.session.get = Mock(return_value=reply(200, payload, url=INSTAGRAM["api"].replace("{username}", "nasa")))
    hit = sweep._probe_api(INSTAGRAM, "nasa")
    assert hit["verdict"] == "found"
    assert hit["display_name"] == "NASA & Space"
    assert hit["profile_pic_url"] == "https://scontent.cdninstagram.com/nasa.jpg"
    sweep.session.close()


@pytest.mark.parametrize("api_status,api_body", [
    (404, b'{"message":"not found"}'),
    (429, b""),
    (200, b'{"data":{"user":null},"status":"ok"}'),
])
def test_api_404_429_or_null_falls_through_to_html_with_clean_display_name(api_status, api_body):
    html_page = (
        b'<html><head>'
        b'<meta property="og:title" content="NASA (&#064;nasa) &#x2022; Instagram photos and videos">'
        b'<meta property="og:image" content="https://scontent.cdninstagram.com/nasa.jpg">'
        b'<title>NASA (&#064;nasa) &#x2022; Instagram photos and videos</title>'
        b'</head><body></body></html>'
    )
    sweep = Sweep("nasa")
    sweep.session.get = Mock(side_effect=[
        reply(api_status, api_body, url=INSTAGRAM["api"].replace("{username}", "nasa")),
        reply(200, html_page, url="https://www.instagram.com/nasa/"),
    ])
    result = sweep.probe(INSTAGRAM)
    assert result["verdict"] == "found"
    assert result["display_name"] == "NASA"
    assert "&#064;" not in result["display_name"]
    assert "&#x2022;" not in result["display_name"]
    assert result["profile_pic_url"] == "https://scontent.cdninstagram.com/nasa.jpg"
    sweep.session.close()


@pytest.mark.parametrize("handle", ["zzqnope99123xqq", "qhvrelbunsta"])
def test_nonexistent_handles_never_produce_found_on_html_or_alternates(handle):
    generic_shell = f'<html><head><title>Instagram</title></head><body><script>{handle}</script></body></html>'.encode()
    control_shell = b'<html><head><title>Instagram</title></head><body><script>abcdefghijkl_extra_padding_to_trigger_diff</script></body></html>'
    sweep = Sweep(handle)
    sweep.session.get = Mock(side_effect=[
        reply(404, b""),  # _probe_api i.instagram.com
        reply(200, generic_shell, url=f"https://www.instagram.com/{handle}/"),  # _html_get
        reply(200, control_shell, url="https://www.instagram.com/abcdefghijkl/"),  # _control_shape
        reply(429, b""),  # alternate 1
        reply(200, generic_shell, url=f"https://www.instagram.com/{handle}/"),  # alternate 2
        reply(200, generic_shell, url=f"https://www.instagram.com/{handle}/?hl=en"),  # alternate 3
        reply(201, b""),  # alternate 4
        reply(200, generic_shell, url=f"https://m.instagram.com/{handle}/"),  # alternate 5
    ])
    result = sweep.probe(INSTAGRAM)
    assert result["verdict"] != "found"
    assert result["exists"] is False
    sweep.session.close()


def test_instagram_peek_limit_stays_within_safe_bounds():
    assert 160_000 <= PEEK_LIMITS["Instagram"] <= 180_000
