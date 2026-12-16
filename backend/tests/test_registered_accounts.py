import json
import subprocess
from types import SimpleNamespace

import httpx
import pytest

from modules import registered_accounts as adapter
from modules import holehe_worker as worker
from modules.email_lookup import _merge_registration_services, _linked_services
import app as appmod
import config

ROW = {"name": "Spotify", "id": "spotify", "domain": "spotify.com", "method": "register"}
TOTAL_CATALOGUE = len(adapter.CATALOG["services"])
TOTAL_ENABLED = sum(r["enabled"] for r in adapter.CATALOG["services"])


@pytest.fixture
def no_live_native(monkeypatch):
    monkeypatch.setattr(
        adapter, "scan_native_checks",
        lambda email: [{
            "service": s["name"], "id": s["id"], "domain": s["domain"],
            "method": s["method"], "engine": s["engine"],
            "status": "unavailable" if s["enabled"] else "skipped",
            "reason": "Native stubbed" if s["enabled"] else s["skip_reason"],
        } for s in adapter.NATIVE_SERVICES],
    )


def test_catalogue_has_expanded_modules_and_spotify_is_eligible():
    rows = adapter.CATALOG["services"]
    assert len(adapter.HOLEHE_SERVICES) == 123
    assert len(rows) >= 150
    assert len(rows) == TOTAL_CATALOGUE
    assert len({r["id"] for r in rows}) == len(rows)
    # 2026-12-08: checks that never answered, or answered "no account" even
    # for widely registered addresses, were measured and disabled. Each one
    # must still say why, so the page never shows an unexplained skip.
    assert TOTAL_ENABLED >= 78  # 60, plus 18 silent checks measured on 2026-12-09
    assert all(r["skip_reason"] for r in rows if not r["enabled"])
    assert next(r for r in rows if r["id"] == "spotify")["enabled"]
    assert all(not r["enabled"] for r in rows if r["method"] == "password recovery")


@pytest.mark.parametrize("raw,state", [({"exists": True}, "found"), ({"exists": False}, "no_signal"),
    ({"exists": False, "rateLimit": True}, "rate_limited"), ({"exists": True, "error": True}, "unavailable"),
    ({"exists": None}, "unavailable"), ({"exists": "true"}, "unavailable"), (None, "unavailable")])
def test_registration_verdict_never_promotes_errors(raw, state):
    assert worker.normalize(raw, ROW)["status"] == state


def test_scraper_failure_without_http_throttle_is_unavailable_not_rate_limited():
    out = worker.normalize({"exists": False, "rateLimit": True}, ROW, http_throttled=False)
    assert out["status"] == "unavailable"
    assert "Scraper/selector" in out["reason"]
    throttled = worker.normalize({"exists": False, "rateLimit": True}, ROW, http_throttled=True)
    assert throttled["status"] == "rate_limited"


def test_spotify_status_130_is_no_signal_not_rate_limited(monkeypatch, tmp_path):
    import hashlib
    import trio
    source = tmp_path / "spotify.py"
    source.write_text("spotify fixture", encoding="utf-8")
    row = {**ROW, "module": "spotify_mod", "enabled": True,
           "sha256": hashlib.sha256(source.read_bytes()).hexdigest()}
    monkeypatch.setattr(worker, "CATALOG", {"services": [row]})
    monkeypatch.setattr(worker, "_resolve_ips", lambda host: ["93.184.216.34"])

    async def spotify(email, client, out):
        resp = await client.get("https://spclient.wg.spotify.com/signup/public/v1/account", params={"validate": "1", "email": email})
        if resp.json().get("status") == 130:
            out.append({"rateLimit": True, "exists": None})

    monkeypatch.setattr(worker.importlib, "import_module", lambda name: SimpleNamespace(__file__=str(source), spotify=spotify))
    real_client = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kwargs: real_client(
        transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"status": 130, "errors": {"email": "This email isn't valid."}})),
        **kwargs,
    ))
    out = trio.run(worker.run, "test@gmail.com", httpx, trio)
    assert out[0]["status"] == "no_signal"


def test_recovery_details_and_raw_provider_payloads_are_not_returned():
    out = worker.normalize({"exists": True, "emailrecovery": "private@x.com", "phoneNumber": "555123", "others": {"FullName": "Secret"}}, ROW)
    assert "private" not in json.dumps(out)
    assert "555123" not in json.dumps(out)
    assert "Secret" not in json.dumps(out)


@pytest.mark.parametrize("provider_request", [
    httpx.Request("POST", "https://example.com/resetPassword", json={"email": "x@example.com"}),
    httpx.Request("POST", "https://example.com/register", json={"email": "x@example.com", "password": "generated"}),
    httpx.Request("GET", "https://example.com/login?passwd=secret"),
    httpx.Request("POST", "https://example.com/check", data={"send_email": "1"}),
    httpx.Request("GET", "http://example.com/check"),
    httpx.Request("POST", "https://example.com/check", json={"user": {"password": "secret"}}),
    httpx.Request("GET", "https://127.0.0.1/check"),
    httpx.Request("GET", "https://169.254.169.254/latest/meta-data/"),
    httpx.Request("GET", "https://localhost/check"),
    httpx.Request("GET", "https://user:pass@example.com/check"),
])
def test_request_guard_blocks_recovery_passwords_cleartext_and_ssrf(provider_request):
    assert not worker.request_allowed(provider_request)


def test_worker_async_ssrf_blocks_private_dns_resolution(monkeypatch, tmp_path):
    import hashlib
    import trio
    source = tmp_path / "ssrf.py"
    source.write_text("ssrf fixture", encoding="utf-8")
    row = {**ROW, "id": "ssrf_test", "module": "ssrf_test", "enabled": True,
           "sha256": hashlib.sha256(source.read_bytes()).hexdigest()}
    monkeypatch.setattr(worker, "CATALOG", {"services": [row]})
    monkeypatch.setattr(worker, "_resolve_ips", lambda host: ["10.0.0.5"])

    async def ssrf_test(email, client, out):
        await client.get("https://evil.example/check")
        out.append({"exists": True})

    monkeypatch.setattr(worker.importlib, "import_module", lambda name: SimpleNamespace(__file__=str(source), ssrf_test=ssrf_test))
    real_client = httpx.AsyncClient
    called = []
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kwargs: real_client(
        transport=httpx.MockTransport(lambda req: called.append(req) or httpx.Response(200)),
        **kwargs,
    ))
    out = trio.run(worker.run, "x@example.com", httpx, trio)
    assert called == []
    assert out[0]["status"] == "skipped"


def test_spotify_validation_request_is_permitted():
    assert worker.request_allowed(httpx.Request("GET", "https://spclient.wg.spotify.com/signup/public/v1/account?validate=1&email=x@example.com"))


def test_worker_failure_preserves_unknown_for_every_service(monkeypatch, no_live_native):
    monkeypatch.setattr(adapter.subprocess, "run", lambda *a, **k: SimpleNamespace(returncode=1, stdout=""))
    out = adapter.scan_registered_accounts("x@example.com")
    assert out["status"] == "unavailable" and out["checked"] == 0
    assert len(out["services"]) == TOTAL_CATALOGUE
    assert out["counts"]["unavailable"] == TOTAL_ENABLED


def test_worker_receives_email_over_stdin_and_coverage_is_not_catalogue_size(monkeypatch, no_live_native):
    def run(args, **kwargs):
        assert "x@example.com" not in str(args)
        assert json.loads(kwargs["input"])["email"] == "x@example.com"
        assert kwargs["timeout"] == 52
        rows = adapter.baseline()
        spotify = next(r for r in rows if r["id"] == "spotify")
        spotify.update(status="found", reason="registration signal")
        return SimpleNamespace(returncode=0, stdout=json.dumps({"services": rows}))
    monkeypatch.setattr(adapter.subprocess, "run", run)
    out = adapter.scan_registered_accounts("x@example.com")
    assert out["found"] == 1 and out["checked"] == 1 and out["partial"]


def test_native_checks_merge_with_worker_failure_as_partial(monkeypatch):
    monkeypatch.setattr(adapter.subprocess, "run", lambda *a, **k: SimpleNamespace(returncode=1, stdout=""))
    monkeypatch.setattr(
        adapter, "scan_native_checks",
        lambda email: [{
            "service": s["name"], "id": s["id"], "domain": s["domain"],
            "method": s["method"], "engine": s["engine"],
            "status": "found" if s["id"] == "canva" else "no_signal",
            "reason": "Native test signal",
        } for s in adapter.NATIVE_SERVICES],
    )
    out = adapter.scan_registered_accounts("x@example.com")
    assert out["status"] == "partial"
    assert out["found"] == 1
    assert out["checked"] == len(adapter.NATIVE_SERVICES)
    canva = next(r for r in out["services"] if r["id"] == "canva")
    assert canva["status"] == "found" and canva["engine"] == "MyRecon native checks"


def test_historical_canva_and_spotify_registration_are_both_linked():
    history = _linked_services({}, None, {}, {"sources": [{"name": "Canva.com", "date": "2019"}, {"name": "Stealer logs"}]}, {}, {})
    out = _merge_registration_services(history, {"services": [
        {"service": "Spotify", "domain": "spotify.com", "status": "found", "reason": "registration signal"},
        {"service": "Canva", "domain": "canva.com", "status": "no_signal", "reason": "no signal"}]})
    assert {r["service"] for r in out["services"]} == {"Spotify", "Canva.com"}
    assert next(r for r in out["services"] if r["service"] == "Canva.com")["kind"] == "breach"


def test_registration_endpoint_validates_email_and_returns_summary(monkeypatch):
    calls = []
    monkeypatch.setattr(config, "RATE_LIMIT_ENABLED", False)
    sample = adapter.result([
        {"service": "Canva", "id": "canva", "domain": "canva.com", "method": "auth lookup",
         "engine": "MyRecon native checks", "status": "found", "reason": "Signal"},
        {"service": "Spotify", "id": "spotify", "domain": "spotify.com", "method": "register",
         "engine": "Holehe", "status": "no_signal", "reason": "No signal"},
    ], "ok")
    monkeypatch.setattr(adapter, "scan_registered_accounts", lambda email: calls.append(email) or sample)
    client = appmod.create_app().test_client()
    assert client.post("/api/email/accounts", json={"email": "bad"}).status_code == 422
    response = client.post("/api/email/accounts", json={"email": "x@example.com"})
    assert response.status_code == 200
    body = response.json
    assert body["registration_checks"]["checked"] == 2
    assert body["linked_services"]["count"] == 1
    assert body["linked_services"]["services"][0]["service"] == "Canva"
    assert body["platform_summary"]["counts"]["linked_platforms"] == 1
    assert body["platform_summary"]["coverage"]["catalogue"] == 2
    assert any(p["id"] == "canva" and p["linked"] for p in body["platform_summary"]["platforms"])
    assert calls == ["x@example.com"]


@pytest.mark.parametrize("payload", [[], {"services": [{}] * 123}, {"services": []}])
def test_malformed_worker_outputs_preserve_unavailable(monkeypatch, no_live_native, payload):
    monkeypatch.setattr(adapter.subprocess, "run", lambda *a, **k: SimpleNamespace(returncode=0, stdout=json.dumps(payload)))
    out = adapter.scan_registered_accounts("x@example.com")
    assert out["status"] == "unavailable" and out["checked"] == 0


def test_process_timeout_preserves_last_complete_checkpoint(monkeypatch, no_live_native):
    rows = adapter.baseline("timeout")
    first = next(i for i, r in enumerate(rows)
                 if r["status"] == "timeout" and r["id"] not in adapter.NATIVE_SERVICE_IDS)
    rows[first].update(status="found", reason="registration signal")
    output = (json.dumps({"status": "partial", "services": rows}) + '\n{"services":').encode()
    def timeout(*args, **kwargs):
        raise subprocess.TimeoutExpired(args[0], 52, output=output)
    monkeypatch.setattr(adapter.subprocess, "run", timeout)
    out = adapter.scan_registered_accounts("x@example.com")
    assert out["status"] == "partial" and out["partial"]
    assert out["checked"] == out["found"] == 1
    enabled_native = sum(s["enabled"] for s in adapter.NATIVE_SERVICES)
    assert out["counts"]["timeout"] == TOTAL_ENABLED - 1 - enabled_native


def test_completed_worker_with_no_answers_is_unavailable(monkeypatch, no_live_native):
    monkeypatch.setattr(adapter.subprocess, "run", lambda *a, **k: SimpleNamespace(
        returncode=0, stdout=json.dumps({"status": "ok", "services": adapter.baseline("timeout")})))
    out = adapter.scan_registered_accounts("x@example.com")
    assert out["status"] == "unavailable" and out["partial"]


def test_worker_reuses_tls_context_and_sets_browser_headers_without_sharing_clients(monkeypatch, tmp_path):
    import hashlib
    import trio
    source = tmp_path / "provider.py"
    source.write_text("reviewed fixture", encoding="utf-8")
    rows = [{**ROW, "id": f"fixture{i}", "module": f"fixture{i}", "enabled": True,
             "sha256": hashlib.sha256(source.read_bytes()).hexdigest()} for i in range(14)]
    rows.append({**rows[0], "id": "spotify", "module": "spotify"})
    monkeypatch.setattr(worker, "CATALOG", {"services": rows})
    context = object()
    calls, clients, started = [], [], []
    monkeypatch.setattr(worker.ssl, "create_default_context", lambda: calls.append(True) or context)
    def module(name):
        async def check(email, client, out):
            started.append(name)
            await trio.lowlevel.checkpoint()
            out.append({"exists": True})
        return SimpleNamespace(__file__=str(source), **{name: check})
    monkeypatch.setattr(worker.importlib, "import_module", module)
    class Client:
        def __init__(self, **kwargs):
            assert kwargs["verify"] is context
            assert kwargs["follow_redirects"] is False
            assert "Mozilla/5.0" in kwargs["headers"]["User-Agent"]
            assert kwargs["headers"]["Accept"]
            assert kwargs["headers"]["Accept-Language"]
            clients.append(self)
        async def __aenter__(self): return self
        async def __aexit__(self, *args): pass
    out = trio.run(worker.run, "x@example.com", SimpleNamespace(AsyncClient=Client), trio)
    assert len(calls) == 1 and len(clients) == 15
    assert "spotify" in started[:24]
    assert all(row["status"] == "found" for row in out)


ADULT_IDS = {"xnxx", "xvideos", "pornhub", "redtube", "babeshows"}


def test_adult_sites_are_never_checked():
    """Privacy invariant (2026-12-08): anyone can type an address, so an adult
    site registration is never reported, the same rule as sensitive breaches.
    Do not re-enable these to raise the found count."""
    rows = {r["id"]: r for r in adapter.CATALOG["services"]}
    for sid in ADULT_IDS:
        assert rows[sid]["enabled"] is False
        assert "adult" in rows[sid]["skip_reason"].lower()


def test_every_enabled_check_was_measured_or_is_native():
    """A disabled row always carries its reason; Instagram's email check stays
    off while Meta blocks it, so it is never counted as a run that answered."""
    rows = {r["id"]: r for r in adapter.CATALOG["services"]}
    assert rows["instagram"]["enabled"] is False
    assert "Meta" in rows["instagram"]["skip_reason"]


def test_native_checks_finish_before_the_holehe_worker_starts(monkeypatch):
    # Side by side, the worker's interpreter start-up starved the native TLS
    # handshakes of CPU on Render's free plan (up to 45 native timeouts).
    order = []

    def native(email):
        order.append("native:start")
        order.append("native:end")
        return []

    def run(*args, **kwargs):
        order.append("worker")
        return SimpleNamespace(returncode=1, stdout="")

    monkeypatch.setattr(adapter, "scan_native_checks", native)
    monkeypatch.setattr(adapter.subprocess, "run", run)
    adapter.scan_registered_accounts("person@example.com")
    assert order == ["native:start", "native:end", "worker"]


def test_low_headroom_does_not_start_helpers_or_report_negatives(monkeypatch):
    monkeypatch.setattr(adapter.runtime_diag, "cgroup", lambda: {"mem_mb": 480, "mem_max_mb": 512})
    monkeypatch.setattr(adapter, "scan_native_checks", lambda _: pytest.fail("Unexpected native work"))
    monkeypatch.setattr(adapter.subprocess, "run", lambda *a, **kw: pytest.fail("Unexpected process"))
    result = adapter.scan_registered_accounts("person@example.com")
    assert result["status"] == "busy"
    assert result["checked"] == 0 and result["counts"]["no_signal"] == 0


def test_scan_logs_one_diag_line_without_the_email(monkeypatch, capsys):
    monkeypatch.setattr(adapter, "scan_native_checks", lambda email: [])
    monkeypatch.setattr(adapter.subprocess, "run", lambda *a, **k: SimpleNamespace(returncode=1, stdout=""))
    monkeypatch.setattr(adapter.runtime_diag, "snapshot", lambda: {"mem_mb": 1, "procs": [["python x.py", 5]]})
    adapter.scan_registered_accounts("secret.person@example.com")
    adapter.scan_registered_accounts("secret.person@example.com")  # second scan: same shape
    err = capsys.readouterr().err
    lines = [l for l in err.splitlines() if l.startswith("email-checks-diag ")]
    assert len(lines) == 2
    payload = json.loads(lines[0].split(" ", 1)[1])
    assert {"native_s", "total_s", "native_timeouts", "worker_timeouts", "end"} <= set(payload)
    assert "secret.person" not in err and "example.com" not in err


def test_a_failing_snapshot_never_breaks_the_scan(monkeypatch):
    def boom():
        raise RuntimeError("no /proc")
    monkeypatch.setattr(adapter, "scan_native_checks", lambda email: [])
    monkeypatch.setattr(adapter.subprocess, "run", lambda *a, **k: SimpleNamespace(returncode=1, stdout=""))
    monkeypatch.setattr(adapter.runtime_diag, "snapshot", boom)
    try:
        adapter.scan_registered_accounts("person@example.com")
    except RuntimeError:
        raise AssertionError("diagnostics must not break a scan")


def test_second_pass_checks_are_enabled_and_silent():
    """2026-12-09: 18 measured silent checks. None may call a reset, OTP or login step."""
    import inspect
    from modules import email_native_checks as native
    added = ["wondershare", "sunnxt", "aslbloom", "secondline", "tatacliq", "annaabi", "hercul",
             "bandlab", "edx", "cake", "marca", "makeuseof", "androidpolice", "screenrant",
             "gamerant", "cbr", "collider", "thegamer"]
    rows = {s["id"]: s for s in native.SERVICES}
    for sid in added:
        assert rows[sid]["enabled"], sid
        runner = native._RUNNERS[sid]
        source = inspect.getsource(runner) if not runner.__name__ == "<lambda>" else ""
        for word in ("forgot", "reset", "passcode", "password", "/login"):
            assert word not in source.lower(), (sid, word)
        if "sendotp" in source.lower():  # Tata Neu: the lookup must ask for no code
            assert '"sendOtp": False' in source, sid
    # Flipkart stays on by the owner's choice (2026-12-09).
    assert rows["flipkart"]["enabled"]
