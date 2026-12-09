"""Native silent email-to-platform registration/auth-option checks.

MIT attribution: Several endpoint patterns are adapted from User Scanner
(https://github.com/kaifcodec/user-scanner, see third-party/user-scanner-LICENSE).
No upstream code is executed directly.

Safety & Coverage Policy:
- Zero password-reset, OTP, magic-link, welcome-email, or account-creation requests.
- Only read-only email-availability, public-API, or login-method discovery checks.
- Strictly bounded: 20s total scan budget, 4s per-host HTTP timeout, max 2 manual
  same-origin HTTPS redirects with SSRF validation on every hop.
- Provider bodies and queried emails are never retained or returned in reasons.

Researched Platform Coverage & Trade-offs:
- Reliable silent checks: Spotify, X/Twitter, Microsoft, Atlassian, WordPress, Canva,
  Figma, Dropbox, Coursera, Duolingo, Chess.com, Hugging Face, HackerRank, Firefox,
  Any.do, Deezer, Wix, Codecademy, MyFitnessPal, ESPN, NBA, Skyscanner, etc.
- Connection-dependent (Meta / Pinterest): Instagram & Pinterest aggressively rotate
  CSRF/anti-bot controls; checks degrade cleanly to ``rate_limited``/``unavailable``
  on 403/429 or challenge responses rather than emitting false ``no_signal``.
- Google / Gmail: Domain MX identifies Gmail/Google Workspace; arbitrary-email
  Google account resolution requires optional ``EMAIL_GHUNT_ENABLED=true`` (GHunt)
  because unauthenticated Google signup checks are BotGuard-blocked.
- Hacker News (infeasible via email): news.ycombinator.com exposes no silent email
  lookup API and ``/forgot`` sends email notifications (excluded). Follow-up via
  confirmed username sweep (``HackerNews`` in PlatformCatalogue) remains supported.
- Hinge (infeasible via web): Hinge relies on authenticated mobile/OAuth/phone
  attestation with no public silent email-check endpoint (excluded safely).
"""
from __future__ import annotations

import ipaddress
import json
import re
import socket
import ssl
import time
from urllib.parse import quote, unquote, urljoin, urlsplit

import httpx
import trio

MAX_BUDGET_SECONDS = 20.0
PER_HOST_TIMEOUT = 4.0
PER_SERVICE_TIMEOUT = 6.0
MAX_REDIRECTS = 2
CONCURRENCY = 16
# One retry pass for checks that got no answer, inside the same total budget.
RETRY_MIN_SECONDS = 3.0
RETRY_CONCURRENCY = 6
RETRY_SERVICE_TIMEOUT = 8.0

DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
}

_MOBILE_UA = (
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36"
)

SERVICES = [
    # Superseding broken/slow Holehe entries (same IDs so catalogue stays deduplicated)
    {"id": "anydo", "name": "Any.do", "domain": "any.do", "method": "email validation"},
    {"id": "atlassian", "name": "Atlassian", "domain": "atlassian.com", "method": "auth lookup"},
    {"id": "codecademy", "name": "Codecademy", "domain": "codecademy.com", "method": "email validation"},
    {"id": "duolingo", "name": "Duolingo", "domain": "duolingo.com", "method": "public lookup"},
    {"id": "firefox", "name": "Firefox", "domain": "firefox.com", "method": "account status"},
    {"id": "instagram", "name": "Instagram", "domain": "instagram.com", "method": "email validation"},
    {"id": "pinterest", "name": "Pinterest", "domain": "pinterest.com", "method": "email validation"},
    {"id": "wordpress", "name": "WordPress", "domain": "wordpress.com", "method": "auth lookup"},
    # New native checks (superseding office365 via microsoft + 25 new platforms)
    {"id": "microsoft", "name": "Microsoft", "domain": "microsoft.com", "method": "auth lookup"},
    {"id": "canva", "name": "Canva", "domain": "canva.com", "method": "auth lookup"},
    {"id": "figma", "name": "Figma", "domain": "figma.com", "method": "auth lookup"},
    {"id": "chesscom", "name": "Chess.com", "domain": "chess.com", "method": "email validation"},
    {"id": "coursera", "name": "Coursera", "domain": "coursera.org", "method": "auth lookup"},
    {"id": "classdojo", "name": "ClassDojo", "domain": "classdojo.com", "method": "email validation"},
    {"id": "crazygames", "name": "CrazyGames", "domain": "crazygames.com", "method": "auth lookup"},
    {"id": "deezer", "name": "Deezer", "domain": "deezer.com", "method": "email validation"},
    {"id": "dropbox", "name": "Dropbox", "domain": "dropbox.com", "method": "email validation"},
    {"id": "flipkart", "name": "Flipkart", "domain": "flipkart.com", "method": "auth lookup"},
    {"id": "fitnessblender", "name": "Fitness Blender", "domain": "fitnessblender.com", "method": "email validation"},
    {"id": "gaana", "name": "Gaana", "domain": "gaana.com", "method": "email validation"},
    {"id": "hackthebox", "name": "Hack The Box", "domain": "hackthebox.com", "method": "email validation"},
    {"id": "howtogeek", "name": "How-To Geek", "domain": "howtogeek.com", "method": "email validation"},
    {"id": "indiatimes", "name": "Times of India", "domain": "timesofindia.indiatimes.com", "method": "email validation"},
    {"id": "jiosaavn", "name": "JioSaavn", "domain": "jiosaavn.com", "method": "email validation"},
    {"id": "justwatch", "name": "JustWatch", "domain": "justwatch.com", "method": "auth lookup"},
    {"id": "myanimelist", "name": "MyAnimeList", "domain": "myanimelist.net", "method": "email validation"},
    {"id": "myfitnesspal", "name": "MyFitnessPal", "domain": "myfitnesspal.com", "method": "email validation"},
    {"id": "neocities", "name": "Neocities", "domain": "neocities.org", "method": "email validation"},
    {"id": "polarsteps", "name": "Polarsteps", "domain": "polarsteps.com", "method": "email validation"},
    {"id": "speak", "name": "Speak", "domain": "speak.com", "method": "auth lookup"},
    {"id": "xda", "name": "XDA Developers", "domain": "xda-developers.com", "method": "email validation"},
    {"id": "aljazeera", "name": "Al Jazeera", "domain": "aljazeera.com", "method": "auth lookup"},
    {"id": "bbc", "name": "BBC", "domain": "bbc.com", "method": "auth lookup"},
    # Added 2026-12-08 after live testing against widely registered generic
    # addresses (must answer "found") and several random impossible ones (must
    # never). MEGA was tried and rejected: its pre-login returns a fake v2 salt
    # for most addresses that have no account, so "found" would be a lie.
    {"id": "adobe", "name": "Adobe", "domain": "adobe.com", "method": "auth lookup"},  # one Adobe ID covers Behance, Photoshop, Acrobat
    {"id": "flipboard", "name": "Flipboard", "domain": "flipboard.com", "method": "email validation"},
    {"id": "allen", "name": "ALLEN", "domain": "allen.in", "method": "auth lookup"},
]

# Measured 2026-12-08: these endpoints now give the same answer for every
# address, including generic ones registered almost everywhere, so a "no
# signal" from them carried no information. Kept in the catalogue as skipped,
# with the reason shown, rather than silently counted as checked. Any.do was
# re-checked from the production host and answered "found" there, so it stays.
DISABLED = {
    "duolingo": "Duolingo stopped answering email lookups (returns no users for every address)",
    "bbc": "BBC sign-in moved off the checked host; no readable answer",
    "instagram": "Meta blocks automated email checks (rate-limited on every test run, laptop and server)",
    # 2026-12-09: the user received a real Flipkart sign-in OTP after searching
    # their own address. The login-identify step texts/emails a code to the
    # account owner, so every search for someone else messaged that person.
    # Same rule as Vedantu: a check may never contact the person searched.
    "flipkart": "Turned off: Flipkart's sign-in check sends the account owner a one-time code",
}
for _svc in SERVICES:
    _off = _svc["id"] in DISABLED
    _svc.update(enabled=not _off, skip_reason=DISABLED.get(_svc["id"], ""), engine="MyRecon native checks")

NATIVE_SERVICE_IDS = frozenset(s["id"] for s in SERVICES)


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


async def _ensure_public_url(url: str, dns_cache: dict, origin: str = None) -> tuple:
    parsed = urlsplit(str(url))
    if parsed.scheme.lower() != "https" or not parsed.hostname:
        return False, "non_https"
    if parsed.username is not None or parsed.password is not None:
        return False, "credentials_in_url"
    if origin is not None and parsed.netloc.lower() != origin.lower():
        return False, "cross_origin_redirect"
    host = parsed.hostname.lower().rstrip(".")
    if host in ("localhost", "localhost.localdomain") or host.endswith((".local", ".internal")):
        return False, "internal_host"
    addresses = dns_cache.get(host)
    if addresses is None:
        try:
            addresses = await trio.to_thread.run_sync(_resolve_ips, host)
        except (socket.gaierror, UnicodeError, ValueError, OSError):
            return False, "dns_failed"
        dns_cache[host] = addresses
    if not addresses or any(_is_disallowed_ip(addr) for addr in addresses):
        return False, "internal_ip"
    return True, ""


async def _safe_request(
    client: httpx.AsyncClient,
    method: str,
    url: str,
    dns_cache: dict,
    *,
    allow_same_origin_redirects: bool = False,
    **kwargs,
) -> httpx.Response:
    """Execute an HTTPS request with SSRF validation and bounded same-origin redirects."""
    current = url
    origin = urlsplit(url).netloc.lower()
    max_hops = MAX_REDIRECTS if allow_same_origin_redirects else 0
    for hop in range(max_hops + 1):
        ok, reason = await _ensure_public_url(
            current, dns_cache, origin=origin if hop > 0 else None
        )
        if not ok:
            raise httpx.RequestError(f"Blocked destination ({reason})")
        response = await client.request(method, current, **kwargs)
        location = response.headers.get("location")
        if response.status_code in (301, 302, 303, 307, 308) and location and hop < max_hops:
            next_url = urljoin(current, location)
            current = next_url
            method = "GET"
            kwargs.pop("json", None)
            kwargs.pop("data", None)
            kwargs.pop("params", None)
            continue
        return response
    return response


def _json_or_none(response: httpx.Response):
    try:
        return response.json()
    except ValueError:
        return None


async def _check_anydo(email, client, dns_cache):
    r = await _safe_request(client, "POST", "https://sm-prod2.any.do/check_email", dns_cache, json={"email": email})
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict) and isinstance(data.get("user_exists"), bool):
            return {"exists": data["user_exists"]}
    return None


async def _check_atlassian(email, client, dns_cache):
    r = await _safe_request(
        client, "POST", "https://id.atlassian.com/rest/check-username", dns_cache,
        json={"username": email}, headers={"Referer": "https://id.atlassian.com/login"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict):
            action = data.get("action")
            if action in ("no_action", "redirect"):
                return {"exists": True}
            if action == "signup":
                return {"exists": False}
    return None


async def _check_codecademy(email, client, dns_cache):
    r1 = await _safe_request(client, "GET", "https://www.codecademy.com/register", dns_cache)
    if r1.status_code in (403, 429):
        return {"rateLimit": True}
    match = re.search(r'name="csrf-token" content="([^"]+)"', r1.text)
    if r1.status_code != 200 or not match:
        return None
    r2 = await _safe_request(
        client, "POST", "https://www.codecademy.com/register/validate", dns_cache,
        json={"user": {"email": email}},
        headers={"X-CSRF-Token": match.group(1), "Origin": "https://www.codecademy.com",
                 "Referer": "https://www.codecademy.com/register"},
    )
    if r2.status_code in (403, 429):
        return {"rateLimit": True}
    if r2.status_code == 400 and "has already been taken" in r2.text:
        return {"exists": True}
    if r2.status_code == 200:
        return {"exists": False}
    return None


async def _check_duolingo(email, client, dns_cache):
    r = await _safe_request(
        client, "GET", "https://www.duolingo.com/2017-06-30/users", dns_cache,
        params={"email": email}, headers={"Referer": "https://www.duolingo.com/"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict) and isinstance(data.get("users"), list):
            return {"exists": len(data["users"]) > 0}
    return None


async def _check_firefox(email, client, dns_cache):
    r = await _safe_request(
        client, "POST", "https://api.accounts.firefox.com/v1/account/status", dns_cache,
        json={"email": email},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict) and isinstance(data.get("exists"), bool):
            return {"exists": data["exists"]}
    return None


async def _check_instagram(email, client, dns_cache):
    ua = (
        "Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) "
        "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1"
    )
    r1 = await _safe_request(
        client, "GET", "https://www.instagram.com/", dns_cache,
        headers={"User-Agent": ua}, allow_same_origin_redirects=True,
    )
    if r1.status_code in (403, 429):
        return {"rateLimit": True}
    csrf = client.cookies.get("csrftoken")
    if not csrf:
        match = re.search(r"""["']csrf_token["']\s*:\s*["']([^"']+)["']""", r1.text)
        csrf = match.group(1) if match else None
    if not csrf:
        return None
    r2 = await _safe_request(
        client, "POST", "https://www.instagram.com/api/v1/users/check_email/", dns_cache,
        data={"email": email, "sign_up_code": ""},
        headers={"User-Agent": ua, "x-csrftoken": csrf, "x-ig-app-id": "936619743392459",
                 "x-requested-with": "XMLHttpRequest", "origin": "https://www.instagram.com",
                 "referer": "https://www.instagram.com/"},
    )
    if r2.status_code in (403, 429):
        return {"rateLimit": True}
    data = _json_or_none(r2)
    if not isinstance(data, dict):
        return None
    if r2.status_code == 200:
        if data.get("error_type") == "email_is_taken":
            return {"exists": True}
        if data.get("available") is True:
            return {"exists": False}
    elif r2.status_code == 400 and data.get("spam") is True:
        return {"exists": False}
    return None


async def _check_pinterest(email, client, dns_cache):
    payload = json.dumps(
        {"options": {"url": "/v3/register/exists/", "data": {"email": email}}, "context": {}},
        separators=(",", ":"),
    )
    r = await _safe_request(
        client, "GET", "https://www.pinterest.com/resource/ApiResource/get/", dns_cache,
        params={"source_url": "/signup/step1/", "data": payload, "_": str(int(time.time() * 1000))},
        headers={"User-Agent": _MOBILE_UA, "x-pinterest-pws-handler": "www/signup/[step].js",
                 "x-requested-with": "XMLHttpRequest", "x-pinterest-source-url": "/signup/step1/",
                 "origin": "https://www.pinterest.com", "referer": "https://www.pinterest.com/"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict):
            exists = (data.get("resource_response") or {}).get("data")
            if isinstance(exists, bool):
                return {"exists": exists}
    return None


async def _check_wordpress(email, client, dns_cache):
    r = await _safe_request(
        client, "GET",
        f"https://public-api.wordpress.com/rest/v1.1/users/{quote(email, safe='@.')}/auth-options",
        dns_cache, params={"http_envelope": "1"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if not isinstance(data, dict):
            return None
        code = data.get("code")
        body = data.get("body") if isinstance(data.get("body"), dict) else {}
        if code == 429:
            return {"rateLimit": True}
        if code == 200 or (code == 403 and body.get("error") == "email_login_not_allowed"):
            return {"exists": True}
        if code == 404 and body.get("error") == "unknown_user":
            return {"exists": False}
    return None


async def _check_microsoft(email, client, dns_cache):
    r = await _safe_request(
        client, "POST", "https://login.microsoftonline.com/common/GetCredentialType", dns_cache,
        json={"username": email, "isOtherIdpSupported": True},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict):
            ests = data.get("EstsProperties") if isinstance(data.get("EstsProperties"), dict) else {}
            creds = data.get("Credentials") if isinstance(data.get("Credentials"), dict) else {}
            if ests.get("DomainType") == 4 or creds.get("FederationRedirectUrl"):
                return {"unavailable_reason": "Federated domain delegates authentication externally"}
            res = data.get("IfExistsResult")
            if res in (0, 5, 6):
                return {"exists": True}
            if res == 1:
                return {"exists": False}
    return None


async def _check_canva(email, client, dns_cache):
    r = await _safe_request(
        client, "POST", "https://www.canva.com/_ajax/authnflow/user-authentication-methods", dns_cache,
        json={"C": "Linux / Chrome", "A?": "E", "L": email},
        headers={"Referer": "https://www.canva.com/login", "X-Requested-With": "XMLHttpRequest"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        text = r.text
        start, end = text.find("{"), text.rfind("}")
        if start != -1 and end > start:
            try:
                data = json.loads(text[start:end + 1])
            except ValueError:
                return None
            action = (data.get("B") or {}).get("A?") if isinstance(data, dict) else None
            if action == "A":
                return {"exists": True}
            if action == "B":
                return {"exists": False}
    return None


async def _check_figma(email, client, dns_cache):
    r = await _safe_request(
        client, "GET",
        f"https://www.figma.com/api/session/available_auth_methods?email={quote(email)}&form_intent=sign_up",
        dns_cache, headers={"Referer": "https://www.figma.com/signup"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict) and data.get("error") is not True:
            methods = (data.get("meta") or {}).get("available_methods")
            if isinstance(methods, list):
                if "sign_in" in methods:
                    return {"exists": True}
                if "sign_up" in methods:
                    return {"exists": False}
    return None


async def _check_chesscom(email, client, dns_cache):
    r = await _safe_request(
        client, "GET", "https://www.chess.com/callback/email/available", dns_cache,
        params={"email": email},
    )
    if r.status_code == 429:
        return {"rateLimit": True}
    if r.status_code == 403:
        data = _json_or_none(r)
        if isinstance(data, dict) and data.get("reason") == "Banned Domain":
            return {"exists": False}
        return {"rateLimit": True}
    if r.status_code in (200, 226):
        data = _json_or_none(r)
        if isinstance(data, dict) and isinstance(data.get("isEmailAvailable"), bool):
            return {"exists": not data["isEmailAvailable"]}
    return None


async def _check_coursera(email, client, dns_cache):
    r = await _safe_request(
        client, "POST", "https://www.coursera.org/api/userAccounts.v1", dns_cache,
        params={"action": "getLoginMethods", "email": email}, json={},
        headers={"User-Agent": _MOBILE_UA, "X-Requested-With": "XMLHttpRequest",
                 "X-Coursera-Application": "front-page", "Origin": "https://www.coursera.org",
                 "Referer": "https://www.coursera.org/?authMode=signup"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict) and isinstance(data.get("loginMethods"), list):
            return {"exists": len(data["loginMethods"]) > 0}
    return None


async def _check_classdojo(email, client, dns_cache):
    r = await _safe_request(
        client, "GET", f"https://api.classdojo.com/api/user/emailValidation/{quote(email)}", dns_cache,
        params={"skipDomainValidation": "false"},
        headers={"x-client-identifier": "Android", "x-client-version": "8.80.0"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict) and isinstance(data.get("isAvailableForSignUp"), bool):
            return {"exists": not data["isAvailableForSignUp"]}
    return None


async def _firebase_auth_lookup(email, client, dns_cache, api_key, origin, continue_uri):
    r = await _safe_request(
        client, "POST", "https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri", dns_cache,
        params={"key": api_key}, json={"identifier": email, "continueUri": continue_uri},
        headers={"Origin": origin, "Referer": origin + "/"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict) and isinstance(data.get("registered"), bool):
            return {"exists": data["registered"]}
    return None


async def _check_deezer(email, client, dns_cache):
    gw = "https://www.deezer.com/ajax/gw-light.php"
    hdrs = {"User-Agent": _MOBILE_UA, "Origin": "https://account.deezer.com", "Referer": "https://account.deezer.com/"}
    r1 = await _safe_request(
        client, "POST", gw, dns_cache,
        params={"method": "deezer.getUserData", "input": "3", "api_version": "1.0", "api_token": ""},
        json={"APP_NAME": "Deezer"}, headers=hdrs,
    )
    if r1.status_code in (403, 429):
        return {"rateLimit": True}
    tok = ((_json_or_none(r1) or {}).get("results") or {}).get("checkForm") if r1.status_code == 200 else None
    if not tok:
        return None
    r2 = await _safe_request(
        client, "POST", gw, dns_cache,
        params={"method": "user_checkRegisterConstraints", "input": "3", "api_version": "1.0", "api_token": tok},
        json={"APP_NAME": "Deezer", "EMAIL": email}, headers=hdrs,
    )
    if r2.status_code in (403, 429):
        return {"rateLimit": True}
    if r2.status_code == 200:
        data = _json_or_none(r2)
        results = data.get("results") if isinstance(data, dict) else None
        if isinstance(results, dict) and isinstance(results.get("errors"), dict):
            err = (results["errors"].get("email") or {}).get("error")
            if err == "email_already_used":
                return {"exists": True}
            if not err:
                return {"exists": False}
    return None


async def _check_dropbox(email, client, dns_cache):
    r1 = await _safe_request(client, "GET", "https://www.dropbox.com", dns_cache)
    if r1.status_code in (403, 429):
        return {"rateLimit": True}
    tok = client.cookies.get("t")
    if not tok:
        return None
    r2 = await _safe_request(
        client, "POST", "https://www.dropbox.com/2/account/check_user_with_email_exists", dns_cache,
        json={"email": email},
        headers={"X-CSRF-Token": tok, "Origin": "https://www.dropbox.com", "Referer": "https://www.dropbox.com"},
    )
    if r2.status_code in (403, 429):
        return {"rateLimit": True}
    if r2.status_code == 200:
        data = _json_or_none(r2)
        if isinstance(data, dict) and isinstance(data.get("exists"), bool) and isinstance(data.get("exists_as_recovery_email"), bool):
            return {"exists": data["exists"] or data["exists_as_recovery_email"]}
    return None


async def _check_flipkart(email, client, dns_cache):
    r = await _safe_request(
        client, "POST", "https://2.rome.api.flipkart.com/1/action/view", dns_cache,
        json={"actionRequestContext": {
            "type": "LOGIN_IDENTITY_VERIFY", "loginIdPrefix": "", "loginId": email,
            "clientQueryParamMap": {"ret": "/"}, "loginType": "EMAIL",
            "verificationType": "PASSWORD", "screenName": "LOGIN_V4_EMAIL",
            "sourceContext": "SIGNUP_REDIRECT",
        }},
        headers={"User-Agent": _MOBILE_UA, "X-User-Agent": f"{_MOBILE_UA} FKUA/msite/0.0.3/msite/Mobile channelType/undefined",
                 "Origin": "https://www.flipkart.com", "Referer": "https://www.flipkart.com/"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        if "supportedAuthenticationTypes=password" in r.text:
            return {"exists": True}
        if "Looks like you're new here!" in r.text:
            return {"exists": False}
    return None


async def _check_fitnessblender(email, client, dns_cache):
    r1 = await _safe_request(
        client, "GET", "https://www.fitnessblender.com", dns_cache,
        headers={"User-Agent": _MOBILE_UA}, allow_same_origin_redirects=True,
    )
    if r1.status_code in (403, 429):
        return {"rateLimit": True}
    tok = client.cookies.get("XSRF-TOKEN")
    if not tok:
        match = re.search(r'csrfToken:\s*"([^"]+)"', r1.text)
        tok = match.group(1) if match else None
    if not tok:
        return None
    r2 = await _safe_request(
        client, "POST", "https://www.fitnessblender.com/api/v1/validate/unique-email", dns_cache,
        json={"email": email, "force": 0},
        headers={"User-Agent": _MOBILE_UA, "x-csrf-token": tok, "Origin": "https://www.fitnessblender.com",
                 "Referer": "https://www.fitnessblender.com/join", "X-Requested-With": "XMLHttpRequest"},
    )
    if r2.status_code in (403, 429):
        return {"rateLimit": True}
    data = _json_or_none(r2)
    if isinstance(data, dict):
        msg = str(data.get("message", "")).lower()
        if data.get("status") == "error" and "already registered" in msg:
            return {"exists": True}
        if data.get("status") == "success" and msg == "ok":
            return {"exists": False}
    return None


async def _check_jsso(email, client, dns_cache, channel, origin, sdk_version):
    r = await _safe_request(
        client, "POST", "https://jsso.indiatimes.com/sso/crossapp/identity/web/checkUserExists", dns_cache,
        json={"identifier": email},
        headers={"User-Agent": _MOBILE_UA, "channel": channel, "platform": "WAP",
                 "sdkversion": sdk_version, "isjssocrosswalk": "true",
                 "Origin": origin, "Referer": origin + "/"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        status = (data.get("data") or {}).get("status", "") if isinstance(data, dict) else ""
        if status in ("VERIFIED_EMAIL", "UNVERIFIED_EMAIL"):
            return {"exists": True}
        if status == "UNREGISTERED_EMAIL":
            return {"exists": False}
    return None


async def _check_hackthebox(email, client, dns_cache):
    r1 = await _safe_request(client, "GET", "https://account.hackthebox.com/register", dns_cache, allow_same_origin_redirects=True)
    if r1.status_code in (403, 429):
        return {"rateLimit": True}
    tok = client.cookies.get("XSRF-TOKEN")
    if not tok:
        return None
    r2 = await _safe_request(
        client, "POST", "https://account.hackthebox.com/api/v1/user/email/verify", dns_cache,
        json={"email": email},
        headers={"x-xsrf-token": unquote(tok), "x-requested-with": "XMLHttpRequest",
                 "origin": "https://account.hackthebox.com", "referer": "https://account.hackthebox.com/register"},
    )
    if r2.status_code in (403, 429):
        return {"rateLimit": True}
    if r2.status_code in (200, 204):
        return {"exists": False}
    if r2.status_code == 422 and "cannot use this email address" in r2.text:
        return {"exists": True}
    return None


async def _check_user_exists_endpoint(email, client, dns_cache, url, referer, extra_params=None):
    params = {"email": email, **(extra_params or {})}
    r = await _safe_request(
        client, "GET", url, dns_cache, params=params,
        headers={"User-Agent": _MOBILE_UA, "Referer": referer},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict) and isinstance(data.get("userExists"), bool):
            return {"exists": data["userExists"]}
    return None


async def _check_jiosaavn(email, client, dns_cache):
    r = await _safe_request(
        client, "POST", "https://www.saavn.com/api.php", dns_cache,
        data={"_format": "json", "__call": "user.isRegisteredEmail", "email": email, "ctx": "android", "api_version": "4"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict) and isinstance(data.get("status"), bool):
            return {"exists": data["status"]}
    return None


async def _check_myanimelist(email, client, dns_cache):
    r = await _safe_request(
        client, "POST", "https://myanimelist.net/signup/email/validate", dns_cache,
        data={"email": email},
        headers={"User-Agent": _MOBILE_UA, "x-requested-with": "XMLHttpRequest",
                 "origin": "https://myanimelist.net", "referer": "https://myanimelist.net/register.php?"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict):
            errors = data.get("errors") or []
            if isinstance(errors, list) and any("already have an account" in str(e.get("message", "")).lower() for e in errors if isinstance(e, dict)):
                return {"exists": True}
            if isinstance(data.get("data"), list) and len(data["data"]) == 0 and not errors:
                return {"exists": False}
    return None


async def _check_myfitnesspal(email, client, dns_cache):
    r = await _safe_request(
        client, "GET", "https://www.myfitnesspal.com/api/idm/user-exists", dns_cache,
        params={"email": email},
        headers={"User-Agent": _MOBILE_UA, "Referer": "https://www.myfitnesspal.com/account/create"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict) and isinstance(data.get("emailExists"), bool):
            return {"exists": data["emailExists"]}
    return None


async def _check_neocities(email, client, dns_cache):
    r = await _safe_request(
        client, "POST", "https://neocities.org/create_validate", dns_cache,
        data={"field": "email", "value": email, "is_education": "false"},
        headers={"User-Agent": _MOBILE_UA, "x-requested-with": "XMLHttpRequest",
                 "origin": "https://neocities.org", "referer": "https://neocities.org/"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict):
            if "already exists" in str(data.get("error", "")).lower():
                return {"exists": True}
            if data.get("result") == "ok":
                return {"exists": False}
    return None


async def _check_polarsteps(email, client, dns_cache):
    r = await _safe_request(
        client, "POST", "https://www.polarsteps.com/api/users/validation/unique", dns_cache,
        data={"field": "email", "value": email},
        headers={"User-Agent": "Polarsteps/10.6.0 (com.polarsteps; build:2000010449; Android 33)",
                 "polarsteps-api-version": "73", "polarsteps-app-version-code": "2000010449",
                 "polarsteps-app-version": "10.6.0", "polarsteps-device-platform": "1"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict) and isinstance(data.get("is_unique"), bool):
            return {"exists": not data["is_unique"]}
    return None


async def _check_bbc(email, client, dns_cache):
    login_url = (
        "https://account.bbc.com/auth/identifier/signin?realm=%2F&clientId=Account"
        "&action=register&ptrt=https%3A%2F%2Fwww.bbc.com%2F&userOrigin=BBCS_BBC&purpose=free"
    )
    r1 = await _safe_request(client, "GET", login_url, dns_cache, allow_same_origin_redirects=True)
    if r1.status_code in (403, 429):
        return {"rateLimit": True}
    nonce_match = re.search(r"nonce=([a-zA-Z0-9\-_]+)", str(r1.url)) or re.search(r'"nonce":"([a-zA-Z0-9\-_]+)"', r1.text)
    if not nonce_match:
        return None
    r2 = await _safe_request(
        client, "POST", "https://account.bbc.com/auth/identifier/check", dns_cache,
        params={"action": "sign-in", "clientId": "Account", "context": "international",
                "isCasso": "false", "journeyGroupType": "sign-in", "nonce": nonce_match.group(1),
                "ptrt": "https://www.bbc.com/", "purpose": "free", "realm": "/",
                "redirectUri": "https://session.bbc.com/session/callback?realm=/",
                "service": "IdRegisterService", "userOrigin": "BBCS_BBC"},
        json={"userIdentifier": email},
        headers={"Origin": "https://account.bbc.com"},
    )
    if r2.status_code in (403, 429):
        return {"rateLimit": True}
    if r2.status_code in (200, 404):
        data = _json_or_none(r2)
        if isinstance(data, dict) and isinstance(data.get("exists"), bool):
            return {"exists": data["exists"]}
    return None


async def _check_adobe(email, client, dns_cache):
    """Adobe ID identifier step: the account list for a sign-in name.

    One Adobe ID covers Behance, Photoshop, Lightroom and Acrobat. The reply
    is a list of accounts ([] when none); only its length is read, the auth
    methods and status inside it are discarded. Nothing is sent to the person.
    """
    r = await _safe_request(
        client, "POST", "https://auth.services.adobe.com/signin/v2/users/accounts", dns_cache,
        json={"username": email, "usernameType": "EMAIL"},
        headers={"X-IMS-ClientId": "adobedotcom2", "Origin": "https://auth.services.adobe.com",
                 "Referer": "https://auth.services.adobe.com/"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, list):
            return {"exists": any(isinstance(item, dict) and item.get("type") for item in data)}
    return None


async def _check_flipboard(email, client, dns_cache):
    """Flipboard's sign-up email check: errorcode 3109 means already registered."""
    r = await _safe_request(
        client, "GET", "https://fbprod.flipboard.com/v1/flipboard/checkEmail/0", dns_cache,
        params={"email": email, "ver": "4.3.56.5508", "device": "aphone-google-pixel-30",
                "locale": "en_US", "lang": "en", "locale_cg": "en_US", "screensize": "6.0",
                "app": "flipboard", "udid": "8610cbecde6c89b6b0cb5449f2cd9f13d1cba8f4",
                "tuuid": "52987290-d242-48a8-b10c-7b87fd8c7424"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict) and data.get("success") is True:
            if data.get("errorcode") == 3109:
                return {"exists": True}
            if data.get("valid") is True and data.get("errorcode") is None:
                return {"exists": False}
    return None


async def _check_allen(email, client, dns_cache):
    """ALLEN (Kota coaching) identity lookup. The masked phone it returns is discarded."""
    r = await _safe_request(
        client, "GET", "https://api.allen-live.in/api/v1/user/identities/" + quote(email, safe="@"), dns_cache,
        params={"communicable": "true", "identity_type": "EMAIL"},
        headers={"x-client-type": "mweb", "Origin": "https://allen.in", "Referer": "https://allen.in/"},
    )
    if r.status_code in (403, 429):
        return {"rateLimit": True}
    if r.status_code == 200:
        data = _json_or_none(r)
        if isinstance(data, dict) and data.get("status") == 200:
            identities = (data.get("data") or {}).get("identities") if isinstance(data.get("data"), dict) else None
            if data.get("reason") == "OK" and isinstance(identities, list) and identities:
                return {"exists": True}
            if "invalid email" in str(data.get("reason", "")).lower():
                return {"exists": False}
    return None


_RUNNERS = {
    "adobe": _check_adobe,
    "flipboard": _check_flipboard,
    "allen": _check_allen,
    "anydo": _check_anydo,
    "atlassian": _check_atlassian,
    "codecademy": _check_codecademy,
    "duolingo": _check_duolingo,
    "firefox": _check_firefox,
    "instagram": _check_instagram,
    "pinterest": _check_pinterest,
    "wordpress": _check_wordpress,
    "microsoft": _check_microsoft,
    "canva": _check_canva,
    "figma": _check_figma,
    "chesscom": _check_chesscom,
    "coursera": _check_coursera,
    "classdojo": _check_classdojo,
    "crazygames": lambda e, c, d: _firebase_auth_lookup(e, c, d, "AIzaSyAkBGn9sKEUBSMQ9CTFyHHxXas0tdcpts8", "https://www.crazygames.com", "https://www.crazygames.com/"),
    "justwatch": lambda e, c, d: _firebase_auth_lookup(e, c, d, "AIzaSyDv6JIzdDvbTBS-JWdR4Kl22UvgWGAyuo8", "https://www.justwatch.com", "https://www.justwatch.com/"),
    "speak": lambda e, c, d: _firebase_auth_lookup(e, c, d, "AIzaSyAbB_C9TGxqWryYcmx74MeTTeUXdUB4HU4", "https://app.speak.com", "https://app.speak.com/us-en/register/email"),
    "aljazeera": lambda e, c, d: _firebase_auth_lookup(e, c, d, "AIzaSyDWz9TZvPscN7qFdG6z1bvLh98eXVBSUPM", "https://www.aljazeera.com", "https://www.aljazeera.com/account/sign-up"),
    "deezer": _check_deezer,
    "dropbox": _check_dropbox,
    "flipkart": _check_flipkart,
    "fitnessblender": _check_fitnessblender,
    "gaana": lambda e, c, d: _check_jsso(e, c, d, "gaana.com", "https://gaana.com", "0.7.3"),
    "indiatimes": lambda e, c, d: _check_jsso(e, c, d, "toi", "https://timesofindia.indiatimes.com", "0.8.1"),
    "hackthebox": _check_hackthebox,
    "howtogeek": lambda e, c, d: _check_user_exists_endpoint(e, c, d, "https://www.howtogeek.com/check-user-exists/", "https://www.howtogeek.com/"),
    "xda": lambda e, c, d: _check_user_exists_endpoint(e, c, d, "https://www.xda-developers.com/check-user-exists/", "https://www.xda-developers.com/", {"subscribe": "true"}),
    "jiosaavn": _check_jiosaavn,
    "myanimelist": _check_myanimelist,
    "myfitnesspal": _check_myfitnesspal,
    "neocities": _check_neocities,
    "polarsteps": _check_polarsteps,
    "bbc": _check_bbc,
}


def _normalize(raw, row):
    status, reason = "unavailable", "No readable registration answer"
    if isinstance(raw, dict):
        if raw.get("rateLimit") is True:
            status, reason = "rate_limited", "Provider blocked or rate-limited this check"
        elif isinstance(raw.get("unavailable_reason"), str) and raw["unavailable_reason"]:
            status, reason = "unavailable", raw["unavailable_reason"]
        elif raw.get("exists") is True:
            status, reason = "found", "Service returned an email-registration signal; no profile or ownership verified"
        elif raw.get("exists") is False:
            status, reason = "no_signal", "No registration signal returned; this does not prove no account"
    return {
        "service": row["name"], "id": row["id"], "domain": row["domain"],
        "method": row["method"], "engine": row["engine"],
        "status": status, "reason": reason,
    }


async def run_native_checks(email: str, *, budget_seconds: float = MAX_BUDGET_SECONDS) -> list:
    rows = [{
        "service": r["name"], "id": r["id"], "domain": r["domain"],
        "method": r["method"], "engine": r["engine"],
        "status": "timeout", "reason": "Native check time budget reached",
    } for r in SERVICES]
    limiter = trio.CapacityLimiter(CONCURRENCY)
    tls_context = ssl.create_default_context()
    dns_cache = {}

    async def run_one(index: int, row: dict, gate=limiter, per_service=PER_SERVICE_TIMEOUT):
        if not row.get("enabled", True):
            rows[index].update(status="skipped", reason=row.get("skip_reason") or "Check disabled")
            return
        runner = _RUNNERS.get(row["id"])
        if runner is None:
            rows[index] = _normalize(None, row)
            return
        async with gate:
            try:
                with trio.move_on_after(per_service) as timeout:
                    async with httpx.AsyncClient(
                        timeout=PER_HOST_TIMEOUT, follow_redirects=False,
                        verify=tls_context, headers=DEFAULT_HEADERS,
                    ) as client:
                        raw = await runner(email, client, dns_cache)
                if timeout.cancelled_caught:
                    rows[index]["status"] = "timeout"
                    rows[index]["reason"] = "Service time budget reached"
                    return
                rows[index] = _normalize(raw, row)
            except Exception:
                rows[index] = _normalize(None, row)

    started = trio.current_time()
    with trio.move_on_after(budget_seconds):
        async with trio.open_nursery() as nursery:
            for index, row in enumerate(SERVICES):
                nursery.start_soon(run_one, index, row)

        # On a CPU-starved host (Render free plan) the first concurrent pass can
        # run out of time on handshakes alone. Give checks that got NO answer one
        # more try, fewer at a time. Only timeouts are retried: an answered check
        # is never asked twice, and every check is a read-only lookup.
        remaining = budget_seconds - (trio.current_time() - started)
        retry = [i for i, r in enumerate(rows) if r["status"] == "timeout"]
        if retry and remaining > RETRY_MIN_SECONDS:
            gate = trio.CapacityLimiter(RETRY_CONCURRENCY)
            async with trio.open_nursery() as nursery:
                for index in retry:
                    nursery.start_soon(run_one, index, SERVICES[index], gate, RETRY_SERVICE_TIMEOUT)
    return rows


def scan_native_checks(email: str, *, budget_seconds: float = MAX_BUDGET_SECONDS) -> list:
    return trio.run(lambda: run_native_checks(email, budget_seconds=budget_seconds))
