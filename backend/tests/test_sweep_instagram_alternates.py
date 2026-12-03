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
