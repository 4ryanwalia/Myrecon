"""Black-box HTTP tests for root AI/crawler text endpoints in web_main.py."""

import importlib
import sys

import pytest


def _load_web_main():
    # web_main.py is laptop-only (gitignored), so a clean checkout such as CI
    # has no module to test: skip there instead of failing every push.
    saved_path = list(sys.path)
    try:
        return importlib.import_module("web_main")
    except ModuleNotFoundError as exc:
        if exc.name != "web_main":
            raise
        pytest.skip("web_main.py is gitignored and only exists on the laptop")
    finally:
        sys.path[:] = saved_path


def test_llms_and_llm_txt_served_with_matching_content_and_no_noindex():
    web_main = _load_web_main()
    client = web_main.app.test_client()

    llms_resp = client.get("/llms.txt")
    llm_resp = client.get("/llm.txt")

    assert llms_resp.status_code == 200
    assert llm_resp.status_code == 200

    assert llms_resp.content_type.startswith("text/plain")
    assert llm_resp.content_type.startswith("text/plain")

    assert "noindex" not in (llms_resp.headers.get("X-Robots-Tag") or "").lower()
    assert "noindex" not in (llm_resp.headers.get("X-Robots-Tag") or "").lower()

    llms_body = llms_resp.get_data(as_text=True)
    llm_body = llm_resp.get_data(as_text=True)

    assert len(llms_body.strip()) > 0
    assert "MyRecon" in llms_body
    assert llm_body == llms_body


def test_robots_txt_served_as_plain_text_without_noindex():
    web_main = _load_web_main()
    client = web_main.app.test_client()
    resp = client.get("/robots.txt")

    assert resp.status_code == 200
    assert resp.content_type.startswith("text/plain")
    assert "noindex" not in (resp.headers.get("X-Robots-Tag") or "").lower()
    assert "Sitemap:" in resp.get_data(as_text=True)
