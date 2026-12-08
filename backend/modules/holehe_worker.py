"""Separate optional runtime. No CLI updater, progress output or recovery data."""
import contextlib
import hashlib
import importlib
import io
import ipaddress
import json
from pathlib import Path
import re
import socket
import ssl
import sys
from urllib.parse import parse_qsl, urlsplit
if __package__:
    from modules import selected_email_checks as selected
else:
    import selected_email_checks as selected

CATALOG = json.loads((Path(__file__).resolve().parents[1] / "data" / "email-account-services.json").read_text(encoding="utf-8"))
CATALOG["services"] += selected.SERVICES

DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7",
    "Accept-Language": "en-US,en;q=0.9",
}

_PRIORITY_IDS = frozenset({
    "huggingface", "hackerrank", "wix", "mewe", "medal", "nba", "skyscanner", "espn",
    "spotify", "twitter", "soundcloud", "amazon", "patreon", "ebay", "venmo",
    "strava", "lastfm", "gravatar", "protonmail", "zoho",
})


def _is_disallowed_ip(address: str) -> bool:
    try:
        parsed = ipaddress.ip_address(address.split("%")[0])
    except ValueError:
        return True
    mapped = getattr(parsed, "ipv4_mapped", None)
    if mapped is not None:
        parsed = mapped
    return (
        parsed.is_private
        or parsed.is_loopback
        or parsed.is_link_local
        or parsed.is_reserved
        or parsed.is_multicast
        or parsed.is_unspecified
    )


def _resolve_ips(host: str) -> list:
    try:
        ipaddress.ip_address(host.split("%")[0])
        return [host]
    except ValueError:
        pass
    info = socket.getaddrinfo(host, None, proto=socket.IPPROTO_TCP)
    return [entry[4][0] for entry in info]


def normalize(raw, row, blocked=False, failed=False, http_throttled=None, invalid_signal=False):
    status, reason = "unavailable", "No readable registration answer"
    if blocked:
        status, reason = "skipped", "Request could create an account, attempt a password, or send a recovery message"
    elif not failed and invalid_signal:
        status, reason = "no_signal", "Service rejected email format or returned no registration signal; this does not prove no account"
    elif http_throttled is True:
        status, reason = "rate_limited", "Provider rate-limited this check"
    elif not failed and isinstance(raw, dict):
        if raw.get("rateLimit") is True:
            if http_throttled is False:
                status, reason = "unavailable", "Scraper/selector failed"
            else:
                status, reason = "rate_limited", "Provider blocked or rate-limited this check"
        elif raw.get("error"):
            pass
        elif raw.get("exists") is True:
            status, reason = "found", "Service returned an email-registration signal; no profile or ownership verified"
        elif raw.get("exists") is False:
            status, reason = "no_signal", "No registration signal returned; this does not prove no account"
    return {"service": row["name"], "id": row["id"], "domain": row["domain"],
            "method": row["method"], "status": status, "reason": reason}


def request_allowed(request):
    url = urlsplit(str(request.url))
    if url.scheme != "https" or not url.hostname:
        return False
    if url.username is not None or url.password is not None:
        return False
    host = url.hostname.lower().rstrip(".")
    if host in ("localhost", "localhost.localdomain") or host.endswith((".local", ".internal")):
        return False
    try:
        ipaddress.ip_address(host.split("%")[0])
        if _is_disallowed_ip(host):
            return False
    except ValueError:
        pass
    if re.search(r"reset|recover|forgot|send.?email|send.?code|send.?otp", url.path, re.I):
        return False
    # Checks may submit email-validation forms. Never submit credentials,
    # create an account with a password, or perform a login attempt.
    payload = request.content.decode("utf-8", errors="ignore")
    fields = dict(parse_qsl(payload))
    try:
        decoded = json.loads(payload)
        if isinstance(decoded, dict): fields.update(decoded)
    except ValueError:
        pass
    fields.update(dict(parse_qsl(url.query)))
    def flatten(value):
        if isinstance(value, dict):
            for key, item in value.items():
                yield key, item
                yield from flatten(item)
        elif isinstance(value, list):
            for item in value: yield from flatten(item)
    fields = dict(flatten(fields))
    if any(re.search(r"pass(word|wd)?|secret|otp", str(key), re.I) and value
           for key, value in fields.items()):
        return False
    if any(re.search(r"send.?email|send.?code|send.?otp", str(key), re.I) and value
           for key, value in fields.items()):
        return False
    return request.method in ("GET", "POST", "HEAD")


async def run(email, httpx, trio, checkpoint=None):
    rows = [{"service": r["name"], "id": r["id"], "domain": r["domain"], "method": r["method"],
             "status": "timeout" if r["enabled"] else "skipped",
             "reason": "Scan time budget reached" if r["enabled"] else r["skip_reason"]}
            for r in CATALOG["services"]]
    limiter = trio.CapacityLimiter(24)
    # Loading the CA store for every client monopolises CPU on small hosts.
    # Keep cookies/sessions isolated, but reuse the immutable TLS trust setup.
    tls_context = ssl.create_default_context()
    dns_cache = {}
    finished = 0

    def save_progress():
        nonlocal finished
        finished += 1
        if checkpoint and finished % 12 == 0:
            checkpoint(rows)

    async def ensure_public_host(request):
        host = (urlsplit(str(request.url)).hostname or "").lower().rstrip(".")
        if not host:
            return False, True
        addresses = dns_cache.get(host)
        if addresses is None:
            try:
                addresses = await trio.to_thread.run_sync(_resolve_ips, host)
            except (socket.gaierror, UnicodeError, ValueError, OSError):
                return False, False
            dns_cache[host] = addresses
        if not addresses or any(_is_disallowed_ip(addr) for addr in addresses):
            return False, True
        return True, False

    async def check(index, row):
        if not row["enabled"]: return
        async with limiter:
            blocked, failed, throttled, invalid_signal = False, False, False, False
            calls = 0
            out = []
            async def before(request):
                nonlocal blocked, calls
                calls += 1
                if (calls > 5 or not request_allowed(request)
                        or (row.get("engine") and not selected.permitted(request, row))):
                    blocked = True
                    raise httpx.RequestError("Request excluded", request=request)
                public_ok, ssrf_blocked = await ensure_public_host(request)
                if not public_ok:
                    if ssrf_blocked:
                        blocked = True
                    raise httpx.RequestError("Destination host blocked or unreachable", request=request)
            async def after(response):
                nonlocal failed, throttled, invalid_signal
                if response.status_code in (403, 429):
                    throttled = True
                elif response.status_code >= 500:
                    failed = True
                elif row["id"] == "spotify" and response.status_code == 200:
                    try:
                        body = await response.aread()
                        data = json.loads(body)
                        if isinstance(data, dict) and data.get("status") == 130:
                            invalid_signal = True
                    except (ValueError, TypeError, AttributeError):
                        pass
            try:
                module = None if row.get("engine") else importlib.import_module(row["module"])
                if module and hashlib.sha256(Path(module.__file__).read_text(encoding="utf-8").encode("utf-8")).hexdigest() != row["sha256"]:
                    rows[index] = normalize(None, row)
                    rows[index]["reason"] = "Module differs from reviewed version"
                    return
                with trio.move_on_after(6) as timeout:
                    async with httpx.AsyncClient(timeout=4, follow_redirects=False, verify=tls_context,
                                                  headers=DEFAULT_HEADERS,
                                                  event_hooks={"request": [before], "response": [after]}) as client:
                        if module:
                            await getattr(module, row["id"])(email, client, out)
                        else:
                            out.append(await selected.check(email, client, row))
                if timeout.cancelled_caught:
                    rows[index]["reason"] = "Service time budget reached"
                    return
                raw = out[-1] if out else None
                if throttled: raw = {"rateLimit": True}
                rows[index] = normalize(raw, row, blocked=blocked, failed=failed,
                                        http_throttled=throttled, invalid_signal=invalid_signal)
            except Exception:
                rows[index] = normalize(None, row, blocked=blocked, http_throttled=throttled)
            finally:
                save_progress()

    with trio.move_on_after(45):
        async with trio.open_nursery() as nursery:
            # Nursery scheduling is not FIFO. Consumers take from this ordered
            # queue so mainstream checks really start before the long tail.
            order = sorted(enumerate(CATALOG["services"]), key=lambda pair: pair[1]["id"] not in _PRIORITY_IDS)
            pending = iter(order)
            async def consume():
                for index, row in pending:
                    await check(index, row)
            for _ in range(min(24, len(order))):
                nursery.start_soon(consume)
    return rows


def main():
    payload = json.loads(sys.stdin.read(1024))
    email = payload.get("email", "")
    if not re.fullmatch(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}", email):
        raise ValueError("Invalid email")
    try:
        import httpx
        import trio
        output = sys.stdout
        def checkpoint(rows):
            print(json.dumps({"status": "partial", "services": rows}), file=output, flush=True)
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            rows = trio.run(run, email, httpx, trio, checkpoint)
        print(json.dumps({"status": "ok", "services": rows}))
    except ImportError:
        print(json.dumps({"status": "unavailable", "services": [
            {"service": r["name"], "id": r["id"], "domain": r["domain"], "method": r["method"],
             "status": "unavailable" if r["enabled"] else "skipped",
             "reason": "Holehe runtime not installed" if r["enabled"] else r["skip_reason"]}
            for r in CATALOG["services"]]}))


if __name__ == "__main__": main()
