import json
import re

import httpx
import pytest
import trio

from modules import email_native_checks as native
from modules import selected_email_checks as selected
from modules import registered_accounts as adapter
from modules import holehe_worker as worker
from modules.email_lookup import _merge_registration_services


@pytest.mark.parametrize("service,code,payload,expected", [
    ("huggingface", 200, "This email address already exists", True),
    ("huggingface", 200, {"error": "A user with this email address already exists."}, True),
    ("huggingface", 200, {"message": "This email address is available."}, False),
    ("huggingface", 200, {"success": "This email address is available."}, False),
    ("huggingface", 200, {}, None),
    ("huggingface", 500, "already exists", None),
    ("hackerrank", 200, {"status": False}, None),
    ("hackerrank", 200, {"status": False, "errors": ["Invalid email"]}, None),
    ("hackerrank", 200, {"internal_status_code": "already_registered"}, True),
    ("hackerrank", 200, {"status": True}, False),
    ("hackerrank", 200, {"status": True, "errors": "already registered"}, None),
    ("wix", 200, {"accountsData": [{"accountId": "1"}]}, True),
    ("wix", 404, {"message": ""}, False),
    ("mewe", 200, {"exists": True}, True),
    ("mewe", 200, {"exists": False}, False),
    ("medal", 200, {"exists": True}, True),
    ("medal", 200, {"exists": False}, False),
    ("nba", 200, {"status": "success", "data": {"isFull": False}}, True),
    ("nba", 400, {"status": "error", "errorCodes": ["INVALID_PROFILE_STATUS"]}, False),
    ("skyscanner", 200, {"preferred_login_methods": ["OTP_EMAIL_4_DIGITS"]}, True),
    ("skyscanner", 404, {"code": 404, "message": "HTTP 404 Not Found"}, False),
    ("espn", 200, {"data": {"guestFlow": "LOGIN_FLOW"}}, True),
    ("espn", 200, {"data": {"guestFlow": "RECOVERY_FLOW"}}, True),
    ("espn", 200, {"data": {"guestFlow": "REGISTRATION_FLOW"}}, False),
])
def test_only_explicit_signals(service, code, payload, expected):
    response = httpx.Response(code, json=payload)
    raw = selected.verdict(service, response)
    assert raw == ({"exists": expected} if expected is not None else None)


def test_selected_catalogue_is_missing_from_holehe_and_preserves_it():
    assert len(adapter.HOLEHE_SERVICES) == 123
    assert len(selected.SERVICES) == 8
    assert len(adapter.CATALOG["services"]) == 176  # 158, plus 18 native checks added 2026-12-09
    assert not ({r["id"] for r in selected.SERVICES} & {r["id"] for r in adapter.HOLEHE_SERVICES})


def test_requests_are_email_only_guarded_and_never_redirected():
    async def run():
        for row in selected.SERVICES:
            calls = []
            async def transport(request):
                assert worker.request_allowed(request)
                assert selected.permitted(request, row)
                assert "x@example.com" not in str(request.url)
                calls.append(request)
                return httpx.Response(302, headers={"location": "https://example.com/reset"})
            async with httpx.AsyncClient(transport=httpx.MockTransport(transport), follow_redirects=False) as client:
                assert await selected.check("x@example.com", client, row) is None
            assert len(calls) == 1
            for request in [
                httpx.Request("POST", row["endpoint"], json={"email": "x@example.com", "password": ""}),
                httpx.Request("POST", row["endpoint"] + "?email=x@example.com", json={"email": "x@example.com"}),
                httpx.Request("POST", "https://example.com/check", json={"email": "x@example.com"}),
            ]:
                assert not selected.permitted(request, row)
    trio.run(run)


def test_failures_and_positive_results_stay_in_registration_schema():
    for code in (403, 429, 500):
        raw = selected.verdict("hackerrank", httpx.Response(code, json={"status": True}))
        row = worker.normalize(raw, selected.SERVICES[1])
        assert row["status"] == ("rate_limited" if code in (403, 429) else "unavailable")
    row = worker.normalize({"exists": True, "email": "x@example.com"}, selected.SERVICES[0])
    aggregate = adapter.result([row])
    merged = _merge_registration_services({"services": []}, aggregate)
    assert merged["services"][0]["kind"] == "registration"
    assert aggregate["checked"] == aggregate["found"] == 1
    assert "x@example.com" not in json.dumps(aggregate)


def test_worker_runs_selected_checks_when_holehe_is_unavailable(monkeypatch):
    real_client = httpx.AsyncClient
    requests = []
    def missing_module(name):
        raise ImportError("Optional runtime missing")
    def transport(request):
        requests.append(request)
        host = request.url.host
        if host == "huggingface.co":
            return httpx.Response(200, json={"error": "A user with this email address already exists."})
        if host == "www.hackerrank.com":
            return httpx.Response(200, json={"status": True})
        if host == "users.wix.com":
            return httpx.Response(404, json={"message": ""})
        if host == "mewe.com":
            return httpx.Response(200, json={"exists": False})
        if host == "medal.tv":
            return httpx.Response(200, json={"exists": True})
        if host == "identity.nba.com":
            return httpx.Response(400, json={"errorCodes": ["INVALID_PROFILE_STATUS"]})
        if host == "mobile.ds.skyscanner.net":
            return httpx.Response(404, json={"code": 404})
        if host == "registerdisney.go.com":
            return httpx.Response(200, json={"data": {"guestFlow": "REGISTRATION_FLOW"}})
        return httpx.Response(500)
    monkeypatch.setattr(worker, "_resolve_ips", lambda host: ["93.184.216.34"])
    monkeypatch.setattr(worker.importlib, "import_module", missing_module)
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kwargs: real_client(
        transport=httpx.MockTransport(transport), **kwargs))
    rows = trio.run(worker.run, "x@example.com", httpx, trio)
    assert len(requests) == len(selected.SERVICES)
    selected_rows = {row["id"]: row for row in rows if row["id"] in {s["id"] for s in selected.SERVICES}}
    assert selected_rows["huggingface"]["status"] == "found"
    assert selected_rows["medal"]["status"] == "found"
    assert selected_rows["hackerrank"]["status"] == "no_signal"
    assert len(rows) == len(adapter.WORKER_SERVICES)
    assert "x@example.com" not in json.dumps(rows)


def test_native_checks_handle_positive_negative_rate_limit_timeout_and_ssrf(monkeypatch):
    real_client = httpx.AsyncClient
    monkeypatch.setattr(native, "_resolve_ips", lambda host: ["93.184.216.34"])

    def transport(request):
        host = request.url.host
        if host == "www.canva.com":
            return httpx.Response(200, text="')]}while(1);</x>//{\"B\":{\"A?\":\"A\"}}")
        if host == "www.figma.com":
            return httpx.Response(200, json={"error": False, "meta": {"available_methods": ["sign_up"]}})
        if host == "www.chess.com":
            return httpx.Response(429, json={})
        if host == "id.atlassian.com":
            raise httpx.ReadTimeout("timeout", request=request)
        if host == "account.bbc.com" and request.method == "GET":
            return httpx.Response(302, headers={"location": "https://account.bbc.com/auth/identifier/signin?nonce=abc123"})
        if host == "account.bbc.com" and request.method == "POST":
            return httpx.Response(200, json={"exists": True})
        return httpx.Response(500)

    monkeypatch.setattr(native.httpx, "AsyncClient", lambda **kwargs: real_client(
        transport=httpx.MockTransport(transport), **kwargs))
    rows = native.scan_native_checks("x@example.com", budget_seconds=5.0)
    by_id = {row["id"]: row for row in rows}
    assert by_id["canva"]["status"] == "found"
    assert by_id["figma"]["status"] == "no_signal"
    assert by_id["chesscom"]["status"] == "rate_limited"
    assert by_id["atlassian"]["status"] == "unavailable"
    # Disabled after live measurement: reported as skipped with its reason,
    # never run and never counted as a negative.
    assert by_id["bbc"]["status"] == "skipped" and "BBC" in by_id["bbc"]["reason"]
    assert by_id["duolingo"]["status"] == "skipped"
    assert "x@example.com" not in json.dumps(rows)


def test_native_safe_request_blocks_cross_origin_and_private_redirects(monkeypatch):
    monkeypatch.setattr(native, "_resolve_ips", lambda host: ["127.0.0.1"] if host == "internal.example" else ["93.184.216.34"])

    async def run():
        dns_cache = {}
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(302, headers={"location": "https://evil.example/steal"})), follow_redirects=False) as c:
            with pytest.raises(httpx.RequestError):
                await native._safe_request(c, "GET", "https://account.bbc.com/login", dns_cache, allow_same_origin_redirects=True)
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(200)), follow_redirects=False) as c:
            with pytest.raises(httpx.RequestError):
                await native._safe_request(c, "GET", "https://internal.example/login", dns_cache)

    trio.run(run)


@pytest.mark.parametrize("payload,expected_status,expected_reason", [
    ({"IfExistsResult": 0, "EstsProperties": {"DomainType": 4}, "Credentials": {"FederationRedirectUrl": "https://sts.microsoftonline.com/x"}},
     "unavailable", "Federated domain delegates authentication externally"),
    ({"IfExistsResult": 0, "EstsProperties": {"DomainType": 3}, "Credentials": {"FederationRedirectUrl": "https://idp.example/sso"}},
     "unavailable", "Federated domain delegates authentication externally"),
    ({"IfExistsResult": 5, "EstsProperties": {"DomainType": 1}, "Credentials": {"FederationRedirectUrl": ""}},
     "found", None),
    ({"IfExistsResult": 1, "EstsProperties": {"DomainType": 1}},
     "no_signal", None),
])
def test_microsoft_federated_vs_managed_domains(monkeypatch, payload, expected_status, expected_reason):
    real_client = httpx.AsyncClient
    monkeypatch.setattr(native, "_resolve_ips", lambda host: ["93.184.216.34"])
    monkeypatch.setattr(native.httpx, "AsyncClient", lambda **kwargs: real_client(
        transport=httpx.MockTransport(
            lambda req: httpx.Response(200, json=payload) if req.url.host == "login.microsoftonline.com" else httpx.Response(500)
        ),
        **kwargs,
    ))
    rows = native.scan_native_checks("x@example.com", budget_seconds=5.0)
    ms = next(r for r in rows if r["id"] == "microsoft")
    assert ms["status"] == expected_status
    if expected_reason:
        assert ms["reason"] == expected_reason


@pytest.mark.parametrize("answers,expected", [
    ({"adobe": (200, [{"type": "individual", "authenticationMethods": [{"id": "password"}]}]),
      "flipboard": (200, {"success": True, "valid": False, "errorcode": 3109, "code": 200}),
      "allen": (200, {"status": 200, "reason": "OK", "data": {"identities": [{"identity_type": "EMAIL"}]}})},
     "found"),
    ({"adobe": (200, []),
      "flipboard": (200, {"success": True, "valid": True, "code": 200}),
      "allen": (200, {"status": 200, "reason": "Invalid email. Please try again.", "data": None})},
     "no_signal"),
    ({"adobe": (429, {}), "flipboard": (403, {}), "allen": (403, {})}, "rate_limited"),
    ({"adobe": (200, {"unexpected": True}), "flipboard": (200, {"success": False}),
      "allen": (500, {})}, "unavailable"),
])
def test_added_native_checks_read_only_explicit_answers(monkeypatch, answers, expected):
    """Adobe, Flipboard and ALLEN (added 2026-12-08): only an explicit answer
    becomes evidence; odd shapes stay unavailable, never a negative."""
    real_client = httpx.AsyncClient
    monkeypatch.setattr(native, "_resolve_ips", lambda host: ["93.184.216.34"])
    hosts = {"auth.services.adobe.com": "adobe", "fbprod.flipboard.com": "flipboard", "api.allen-live.in": "allen"}
    monkeypatch.setattr(native, "SERVICES", [s for s in native.SERVICES if s["id"] in answers])
    seen = []

    def transport(request):
        sid = hosts[request.url.host]
        seen.append(request)
        status, body = answers[sid]
        return httpx.Response(status, json=body)

    monkeypatch.setattr(native.httpx, "AsyncClient", lambda **kwargs: real_client(
        transport=httpx.MockTransport(transport), **kwargs))
    rows = native.scan_native_checks("x@example.com", budget_seconds=5.0)
    assert {r["id"]: r["status"] for r in rows} == {sid: expected for sid in answers}
    assert "x@example.com" not in json.dumps(rows)
    # Lookups only: no password, OTP or reset field is ever sent.
    for request in seen:
        sent = (request.content or b"").decode() + str(request.url)
        assert not re.search(r"pass(word)?|otp|reset|recover", sent, re.I)
