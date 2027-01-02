"""
MyRecon API, Flask backend (deploy target: Render).

A stateless JSON API. All heavy OSINT work lives in `services/` and
`modules/`; this file is only routing, validation, CORS, rate limiting,
caching, and error handling.

Run locally:   python app.py
Run on Render: gunicorn wsgi:app  (see Procfile)
"""

import functools
import hashlib
import json
import logging
import os
import re
import sys
import threading
import uuid

from flask import Flask, request, Response, jsonify, stream_with_context

import config
from core.cache import TTLCache
from core.ratelimit import RateLimiter
from core import clientip, guest_reports, responses, validation
from core.firebase_auth import AuthError, verify_id_token
from core.plans import GuestLimit, NoAllowance, StandardLimit

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
# HTTPX's per-request INFO messages include upstream URLs with user input.
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("myrecon")

_cache = TTLCache(ttl=config.CACHE_TTL)
_limiter = RateLimiter(config.RATE_LIMIT_REQUESTS, config.RATE_LIMIT_WINDOW)
_trial_event_limiter = RateLimiter(45, 60)
# Token-authenticated workers only. Each runs several jobs, and every job sends
# its own heartbeats and checkpoints; a refused one abandons a running scan.
_worker_limiter = RateLimiter(600, 60)
_public_enrich_limiter = RateLimiter(10, 60)
PUBLIC_ENRICH_PLATFORMS = frozenset({"Instagram", "Pinterest", "TikTok", "Threads"})


def create_app() -> Flask:
    app = Flask(__name__)
    app.config["JSON_SORT_KEYS"] = False
    app.url_map.strict_slashes = False
    # Every endpoint takes one short string. Without a cap, `get_json(force=True)`
    # will happily allocate whatever is posted, so a single large body is a
    # memory-exhaustion lever on a 512 MB instance. Werkzeug rejects anything
    # over this with a 413 before the body is read.
    app.config["MAX_CONTENT_LENGTH"] = config.MAX_BODY_BYTES
    app.secret_key = config.SECRET_KEY

    _register_cors(app)
    _register_hooks(app)
    _register_routes(app)
    _register_errors(app)
    from core import subscriptions
    subscriptions.register(app, _require_user)
    return app


# ── CORS ─────────────────────────────────────────────────────────

# This API serves JSON and nothing else, no HTML, no scripts, no frames, so
# the policy can be the strictest one there is. It matters despite the absence
# of markup: it is what stops a browser from executing anything should a
# response ever be coaxed into being rendered as a document.
_API_CSP = (
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
)

# No feature of the browser is needed to read a JSON response.
_API_PERMISSIONS_POLICY = (
    "geolocation=(), microphone=(), camera=(), payment=(), usb=(), "
    "magnetometer=(), gyroscope=(), accelerometer=(), interest-cohort=()"
)


def _register_cors(app: Flask) -> None:
    allowed = set(config.ALLOWED_ORIGINS)

    @app.after_request
    def apply_cors(resp):
        origin = request.headers.get("Origin", "")
        if config.CORS_ALLOW_ANY:
            # Literal "*", never a reflection of what was sent. The literal form
            # can't be combined with credentials, which is exactly what makes it
            # safe; reflecting the caller's Origin would hand any site the same
            # access the real frontend has. Production strips "*" in config.py,
            # so this branch is development only.
            resp.headers["Access-Control-Allow-Origin"] = "*"
        elif origin and origin in allowed:
            resp.headers["Access-Control-Allow-Origin"] = origin
            resp.headers["Vary"] = "Origin"

        if resp.headers.get("Access-Control-Allow-Origin"):
            resp.headers["Access-Control-Allow-Methods"] = "GET, POST, DELETE, OPTIONS"
            # Authorization carries a signed-in user's Firebase ID token. A
            # bearer header, not a cookie, so nothing rides along on a
            # cross-site request and credentials mode stays off.
            resp.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
            resp.headers["Access-Control-Max-Age"] = "86400"

        # Security headers applied to every response, CORS or not.
        resp.headers["Content-Security-Policy"] = _API_CSP
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["X-Frame-Options"] = "DENY"
        resp.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        resp.headers["Permissions-Policy"] = _API_PERMISSIONS_POLICY
        # The API is HTTPS-only and always has been, so pinning it costs
        # nothing and removes the first plaintext request from the picture.
        # No preload directive: this host is a subdomain of a domain whose
        # apex preload list entry is managed by the frontend, and claiming
        # preload from here would be claiming it for a domain we don't serve.
        resp.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        # Search engines should not be indexing JSON endpoints.
        resp.headers["X-Robots-Tag"] = "noindex, nofollow"
        # Stop another origin from pulling API responses into its own process
        # via <img>/<script> side channels (Spectre-style cross-origin reads).
        resp.headers["Cross-Origin-Resource-Policy"] = (
            "cross-origin" if request.path == "/api/email/photo" else "same-site"
        )
        # Count top-level JSON tools once, excluding enrichment subrequests.
        count_tools = {"/api/fullname", "/api/email", "/api/domain", "/api/dns",
                       "/api/whois", "/api/ip", "/api/subdomains", "/api/image"}
        if (request.method == "POST" and request.path in count_tools and
                resp.status_code == 200 and resp.is_json):
            if request.path == "/api/email":
                # Free email lookups deliberately accept malformed/expired auth headers.
                # Aggregate usage must not add an authentication or billing dependency.
                try:
                    from core import plans
                    plans.record_scan()
                except Exception as exc:
                    log.warning("Could not update scan count (%s)", type(exc).__name__)
            else:
                user = _signed_in_user()
                _remember(user["sub"] if user else None, resp.get_json())
        if request.path.startswith("/api/"):
            # A shared cache must never mix a signed-in full report with the
            # guest projection of the same URL, including POST/cache hits.
            resp.headers["Cache-Control"] = "private, no-store"
            resp.headers.add("Vary", "Authorization")
        return resp


# ── Request hooks: rate limiting ─────────────────────────────────

def _client_ip() -> str:
    """
    The key the rate limiter buckets on.

    Taking `X-Forwarded-For.split(",")[0]`, the previous implementation, read
    the one field in the request the caller writes, so rotating that header made
    the limit vanish. Measured against production before the fix: 34 requests
    with a rotating value, 34x 200. The same 34 without it, 30x 200 then 429.
    core/clientip.py explains the ordering that replaces it.
    """
    return clientip.resolve(
        request.headers,
        request.remote_addr or "",
        trusted_proxy_depth=config.TRUSTED_PROXY_DEPTH,
    )


def _register_hooks(app: Flask) -> None:
    @app.before_request
    def rate_limit():
        if config.SCAN_OFFLOAD_ENABLED and request.path.startswith("/api/"):
            from services.scan_job_api import worker_authenticated
            from services import scan_job_runner
            from core.scan_jobs import available
            if available():
                scan_job_runner.ensure_started()
                try:
                    from services.colab_recovery import ensure_started as ensure_colab_started
                    ensure_colab_started()
                except Exception:
                    pass
            if request.path.startswith("/api/scan-worker/") and worker_authenticated():
                allowed, retry_after = _worker_limiter.check("scan-worker")
                if not allowed:
                    resp = responses.error("Worker rate limit exceeded.", 429, "rate_limited")
                    resp[0].headers["Retry-After"] = str(retry_after)
                    return resp
                return None
        if not config.RATE_LIMIT_ENABLED:
            return None
        if request.method == "OPTIONS" or request.path == "/api/health":
            return None
        if not request.path.startswith("/api/"):
            return None
        # Optional measurement must never exhaust a buyer's checkout quota.
        limiter = (_trial_event_limiter if request.path in ("/api/trial-steps", "/api/billing/checkout-outcome")
                   else _limiter)
        allowed, retry_after = limiter.check(_client_ip())
        if not allowed:
            resp = responses.error(
                "Rate limit exceeded. Please slow down and try again shortly.",
                status=429, code="rate_limited",
            )
            resp[0].headers["Retry-After"] = str(retry_after)
            return resp
        return None


# ── Caching helper ───────────────────────────────────────────────

def _cache_key(name: str, *parts) -> str:
    raw = "|".join([name, *[str(p) for p in parts]])
    return hashlib.sha256(raw.encode()).hexdigest()


def cached(name: str):
    """Wrap a producer with the TTL cache keyed on its arguments."""
    def decorator(fn):
        @functools.wraps(fn)
        def wrapper(*args):
            if not config.CACHE_ENABLED:
                return fn(*args)
            key = _cache_key(name, *args)
            hit = _cache.get(key)
            if hit is not None:
                return hit
            value = fn(*args)
            # Never cache soft errors.
            if (isinstance(value, dict) and value.get("status") != "error" and not value.get("partial")
                    and (name != "email" or value.get("summary", {}).get("breach_status") == "ok")):
                _cache.set(key, value)
            return value
        return wrapper
    return decorator


class PayloadTooLarge(Exception):
    """Body exceeded MAX_BODY_BYTES."""


# The three content types a browser can send cross-origin from a plain <form>
# without asking permission first. Refusing them is what forces a preflight,
# and a preflight is the only thing CORS can actually block.
_SIMPLE_REQUEST_TYPES = (
    "application/x-www-form-urlencoded",
    "multipart/form-data",
    "text/plain",
)


class UnsupportedMediaType(Exception):
    """POST arrived without a JSON content type."""


def _require_json_content_type() -> None:
    """
    Insist on `Content-Type: application/json` for writes.

    `get_json(force=True)` parses the body whatever the header says, which
    quietly undoes CORS for requests: any page anywhere can submit a form with
    `enctype="text/plain"` carrying a JSON body, and because that is a "simple
    request" the browser sends it with no preflight and no permission asked.
    The response is unreadable to the attacker, CORS still covers reading,
    but the request lands, which is enough to spend this API's rate limit and
    its outbound quota through someone else's browser.

    Requiring a content type that is not on the simple list means the browser
    must preflight, and the preflight goes through the allowlist in
    `_register_cors`. There is no session or cookie here for a classic CSRF to
    ride, so this closes the remaining half rather than a data-loss hole.
    """
    declared = (request.content_type or "").split(";")[0].strip().lower()
    if declared in _SIMPLE_REQUEST_TYPES or not declared:
        raise UnsupportedMediaType()


def _json_body() -> dict:
    """
    Parse the request body, refusing anything oversized first.

    `MAX_CONTENT_LENGTH` alone is not enough to rely on here. Werkzeug only
    began enforcing it for non-form bodies in 2.3, and `silent=True` swallows
    the 413 it raises when it does, so on an older stack an oversize body was
    parsed in full and on a newer one it came back as an empty dict and a
    confusing 422. Checking the declared length explicitly gives the same answer
    on every version, and a chunked body with no declared length is still capped
    by `MAX_CONTENT_LENGTH` underneath.
    """
    _require_json_content_type()
    declared = request.content_length
    if declared is not None and declared > config.MAX_BODY_BYTES:
        raise PayloadTooLarge()
    return request.get_json(force=True, silent=True) or {}


# ── Accounts ─────────────────────────────────────────────────────

class SignInRequired(Exception):
    """This action needs an account."""


class AccountsUnavailable(Exception):
    """Accounts are switched off on this deploy (no store configured)."""


def _signed_in_user():
    """
    The verified Firebase user for this request, or None for a guest.

    A token that is present but bad raises AuthError (401) rather than quietly
    downgrading to guest, so the page refreshes its sign-in instead of silently
    spending the visitor's guest allowance.
    """
    header = request.headers.get("Authorization", "")
    if not header:
        if config.DEV_TEST_ACCOUNT:  # local testing only, see config.py
            return {"sub": "dev-test-user", "email": "dev@localhost", "name": "Dev Test"}
        return None
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise AuthError("Malformed Authorization header.")
    return verify_id_token(token.strip())


def _require_user():
    user = _signed_in_user()
    if user is None:
        raise SignInRequired()
    return user


def _scope(body: dict) -> str:
    scope = str(body.get("scope") or "standard").strip().lower()
    if scope not in ("standard", "full", "extended"):
        raise validation.ValidationError("scope must be 'standard', 'full' or 'extended'.")
    return scope


def _admit_scan(scope: str, cached: bool, job_id=None):
    """
    Decide whether this scan may run, charging the allowance it uses.

    Returns (uid, charged) where `charged` names the allowance to refund if
    the scan fails, or None when nothing was charged. Guests may only run
    Quick scans; Standard and Extended require sign-in before admission.
    """
    from core import plans, store

    user = _signed_in_user()
    if user is None:
        if scope in ("full", "extended"):
            # The Extended tier retains its signed-in credit requirement.
            raise SignInRequired()
        if job_id:
            plans.consume_guest_scan(_client_ip(), job_id=job_id)
        else:
            plans.consume_guest_scan(_client_ip())
        return None, None
    if not store.persistent():
        raise AccountsUnavailable()
    uid = user["sub"]
    account = plans.get_account(uid, user.get("email", ""), user.get("name", ""))
    if scope in ("standard", "full"):
        # Quick and full scans share one daily allowance per free account.
        # Cached requests count too; reopening saved reports does not.
        if job_id:
            return uid, plans.consume_standard_scan(uid, job_id=job_id)
        return uid, None if account["standard_scans_unlimited"] else plans.consume_standard_scan(uid)
    if scope == "extended":
        # Unlimited with a subscription or pass. Older purchases spend credits,
        # except on cached results. A free account gets one locked preview:
        # `charged` is then plans.PREVIEW_SOURCE and the report must go through
        # _extended_preview before it leaves the server.
        if cached and (account["extended_scans_unlimited"] or account["extended_scans_left"] > 0):
            return uid, None
        return uid, (plans.consume_extended_scan(uid, job_id=job_id) if job_id
                     else plans.consume_extended_scan(uid))


def _remember(uid, data):
    """Count a completed scan without storing its input or findings."""
    if isinstance(data, dict) and data.get("status") != "error":
        from core import plans
        try:
            plans.record_scan(uid)
        except Exception as exc:
            log.warning("Could not update scan count (%s)", type(exc).__name__)
    return None


# Concurrent full and extended sweeps in this worker. Each holds 24 sockets.
_full_slots = threading.BoundedSemaphore(1 if config.SCAN_OFFLOAD_ENABLED else max(1, config.FULL_SCAN_SLOTS))


def _card_key(result: dict) -> tuple:
    return (result.get("platform") or result.get("source"), result.get("url"))

# Guest Quick scans show this many result cards in full (owner's choice,
# 24 Nov 2026: raised from 2). Every other tier is unchanged.
GUEST_VISIBLE_CARDS = 5



# Visible guest slots go to the strongest evidence first. A "low" card is a
# 200 page with nothing account-specific on it, which on sites that answer
# every handle the same way is indistinguishable from no account, so it must
# never take a free slot ahead of a confirmed profile.
_CONFIDENCE_RANK = {"high": 0, "medium": 1, None: 1, "low": 2}


def _confidence_rank(card: dict) -> int:
    return _CONFIDENCE_RANK.get(card.get("confidence"), 1)


def _guest_slot_eligible(card: dict) -> bool:
    """A live card may claim a visible slot the moment it arrives."""
    return _confidence_rank(card) < 2


def _guest_quick_preview(data: dict, visible_keys=None, limit=GUEST_VISIBLE_CARDS) -> dict:
    """Return the guest's visible cards and counts, without hidden details or cache mutation."""
    groups = data.get("results") or {}
    cards = [(kind, card) for kind in ("profiles", "documents", "mentions")
             for card in groups.get(kind, [])]
    selected = []
    if visible_keys:
        # A live stream already decided which cards the guest saw; the final
        # report reveals exactly those, never a different one.
        for key in visible_keys:
            selected.extend((kind, card) for kind, card in cards
                            if _card_key(card) == key and (kind, card) not in selected)
    else:
        # Same slot rule as the live path, best evidence first. sorted() is
        # stable, so equal confidence keeps the scan's own order.
        for entry in sorted(cards, key=lambda entry: _confidence_rank(entry[1])):
            if limit is not None and len(selected) >= limit:
                break
            if _guest_slot_eligible(entry[1]):
                selected.append(entry)
    if limit is not None:
        selected = selected[:limit]
    # A found Instagram account is always shown, even past the free cards:
    # it is the profile most guests came to look up, and in a live scan it is
    # among the slowest to answer, so "first to arrive" often missed it.
    selected.extend(entry for entry in cards
                    if entry[0] == "profiles" and entry[1].get("platform") == "Instagram"
                    and entry not in selected)
    results = {kind: [card for group, card in selected if group == kind]
               for kind in ("profiles", "documents", "mentions")}
    # Weak cards are not guest findings at all: measured 24 Nov 2026, an
    # impossible 12-letter handle gets 15 of them on Quick (sites that answer
    # every handle alike), so counting them would show locked "results" for a
    # name that exists nowhere. They are reported only as a separate count.
    counted = [entry for entry in cards
               if _guest_slot_eligible(entry[1]) or entry in selected]
    summary = {key: value for key, value in (data.get("summary") or {}).items()
               if key in ("total", "profiles", "documents", "mentions", "checked", "rejected")}
    summary.update(total=len(counted), clusters=0, exposures=0)
    return {
        "status": data.get("status", "ok"), "query": data.get("query") or {},
        "summary": summary, "results": results,
        "partial": bool(data.get("partial")),
        "errors": [{"source": error.get("source", "username_check"),
                    "code": error.get("code", "unavailable"), "retryable": True,
                    "message": "Some checks could not complete. Displaying completed guest results."}
                   for error in data.get("errors", [])],
        "guest_preview": {"visible_cards": len(selected),
                          "hidden_cards": max(0, len(counted) - len(selected)),
                          "unconfirmed": len(cards) - len(counted),
                          "requires_sign_in": True},
        # Only the verdict, so the page can offer a manual Instagram link when
        # our server could not read Instagram. No hidden card detail leaves.
        "instagram_check": next(
            ({"verdict": check.get("verdict", "unknown")}
             for check in data.get("platform_checks") or []
             if check.get("platform") == "Instagram"), None),
    }

def _guest_quick_event(event: dict, seen: set, visible: list, limit=GUEST_VISIBLE_CARDS):
    """Never send hidden card fields in live events or progress text."""
    kind = event.get("type")
    if kind == "found":
        result = event.get("result") or {}
        instagram = result.get("platform") == "Instagram"
        if not (_guest_slot_eligible(result) or instagram):
            return None  # a weak card is neither shown nor counted as locked
        key = _card_key(result)
        if key in seen:
            return None
        seen.add(key)
        if limit is None or len(visible) < limit or instagram:
            visible.append(key)
            return event
        return {"type": "found_locked", "count": len(seen) - len(visible)}
    if kind == "complete":
        return {**event, "data": _guest_quick_preview(event.get("data") or {}, visible, limit)}
    if kind == "progress":
        return {"type": "progress", "percent": event.get("percent", 0),
                "phase": event.get("phase", "Checking platforms"),
                "detail": "Quick scan in progress…"}
    if kind == "error":
        return {"type": "error", "error": "The scan could not complete. Please try again."}
    return event if kind == "heartbeat" else None


# Extended-only finds a free account's single preview shows in full.
EXTENDED_PREVIEW_CARDS = 3


def _standard_platform_names() -> frozenset:
    from modules.sweep import CATALOGUE
    return frozenset(platform["name"] for platform in CATALOGUE)


def _extended_preview(data: dict) -> dict:
    """One Extended report for a free account, with most new finds locked.

    Everything on the Standard platforms stays open, because the same account
    can scan those for free. Of the finds only Extended can make, the best
    EXTENDED_PREVIEW_CARDS are shown and the rest leave as a number. The check
    log and identity links are trimmed as well: they name every platform that
    answered "found", which would give the locked ones away.
    """
    if not isinstance(data, dict) or data.get("status") == "error":
        return data
    standard = _standard_platform_names()
    groups = data.get("results") or {}
    extra = [card for kind in ("profiles", "documents", "mentions") for card in groups.get(kind, [])
             if card.get("platform") not in standard]
    # A "low" find is a page we could not tell from a missing account. It is
    # not something to sell, so it is reported apart and never counted as locked.
    strong = sorted((card for card in extra if _guest_slot_eligible(card)), key=_confidence_rank)
    shown = strong[:EXTENDED_PREVIEW_CARDS]
    open_names = standard | {card.get("platform") for card in shown}
    results = {kind: [card for card in groups.get(kind, [])
                      if card.get("platform") in standard or any(card is item for item in shown)]
               for kind in ("profiles", "documents", "mentions")}

    def is_open(row):
        return row.get("platform") in open_names

    clusters = [cluster for cluster in data.get("identity_clusters") or []
                if all(is_open(row) for row in cluster.get("platforms") or [])]
    summary = {**(data.get("summary") or {}), **{kind: len(rows) for kind, rows in results.items()},
               "total": sum(len(rows) for rows in results.values()), "clusters": len(clusters)}
    return {**data, "results": results, "identity_clusters": clusters, "summary": summary,
            **{key: [row for row in data.get(key) or [] if row.get("platform") in standard]
               for key in ("platform_checks", "unverified", "rejected")},
            "extended_preview": {"shown": len(shown), "hidden": len(strong) - len(shown),
                                 "unconfirmed": len(extra) - len(strong)}}


def _extended_preview_event(event: dict, locked: set):
    """Live view of the same scan: Extended-only finds arrive only as a count."""
    kind = event.get("type")
    if kind == "complete":
        return {**event, "data": _extended_preview(event.get("data"))}
    if kind == "progress":  # the detail line can name a platform and its verdict
        return {"type": "progress", "percent": event.get("percent", 0),
                "phase": event.get("phase", "Checking platforms"), "detail": "Extended scan in progress…"}
    if kind != "found":
        return event
    result = event.get("result") or {}
    if result.get("platform") in _standard_platform_names():
        return event
    key = _card_key(result)
    if not _guest_slot_eligible(result) or key in locked:
        return None
    locked.add(key)
    return {"type": "found_locked", "count": len(locked)}


def _standard_response(tool, data, user=None, charged=None):
    """Never mutate the full cached report when projecting it for a guest."""
    from core import plans
    if user:
        return _extended_preview(data) if charged == plans.PREVIEW_SOURCE else data
    if tool == "username":
        return _guest_quick_preview(data, limit=GUEST_VISIBLE_CARDS)
    return guest_reports.standard(tool, data)


def _guest_username_event(event):
    kind = event.get("type")
    if kind == "progress":
        return guest_reports.progress(event)
    if kind == "complete":
        return {"type": "complete", "data": guest_reports.standard("username", event.get("data")),
                "history_id": None}
    if kind == "error":
        return {"type": "error", "error": "The scan could not complete. Please try again."}
    # Found events are arrival order, not the final card order. Sending their
    # raw details would expose findings later placed behind the third card.
    return None


# ── Routes ───────────────────────────────────────────────────────

def _register_routes(app: Flask) -> None:
    from services import handle_tryout
    handle_tryout.register(app, _json_body)
    from services import spotify_lookup
    spotify_lookup.register(app, _json_body)
    from services import scan_job_api
    scan_job_api.register(app, sys.modules[__name__])
    from modules import registered_accounts
    registered_accounts.set_remote(scan_job_api.email_checks_on_worker)
    from core.android_referrals import register_routes as register_android_referrals
    register_android_referrals(app, _json_body, responses)
    from core.android_billing import register_routes as register_android_billing
    register_android_billing(app, _json_body, responses)
    from core.android_pro import register_routes as register_android_pro
    register_android_pro(app, _json_body, responses)
    from core.android_growth import register_routes as register_android_growth
    register_android_growth(app, _json_body, responses)
    from services.search import search_username, search_fullname
    from services.email import scan_email
    from services.image import scan_image
    from services.network import scan_domain, scan_dns, scan_whois, scan_ip, scan_subdomains
    from services.enrich import enrich_profile
    from modules.wayback import history as wayback_history

    cached_username = cached("username")(search_username)
    cached_fullname = cached("fullname")(search_fullname)
    cached_image = cached("image")(scan_image)
    cached_domain = cached("domain")(scan_domain)
    cached_dns = cached("dns")(scan_dns)
    cached_whois = cached("whois")(scan_whois)
    cached_ip = cached("ip")(scan_ip)
    cached_subdomains = cached("subdomains")(scan_subdomains)
    cached_enrich = cached("enrich")(enrich_profile)

    def _wayback(url: str) -> dict:
        found = wayback_history(url)
        # Being throttled is a temporary failure, not an answer. Tag it so the
        # TTL cache refuses to pin it, otherwise one 429 would be served back
        # as "never archived" for the whole cache window.
        return {"status": "error", **found} if found.get("rate_limited") else found

    cached_wayback = cached("wayback")(_wayback)

    @app.route("/api/health")
    def health():
        from core import privacy_cleanup
        return responses.ok({
            "service": {**config.public_config(), "features": {**config.public_config()["features"], "cache": False}},
            "revision": os.getenv("RENDER_GIT_COMMIT", ""),
            "scan_storage": {"persistent": False, "result_cache": False,
                             "legacy_cleanup": privacy_cleanup.status()},
            # How this caller is identified for rate limiting. It echoes only
            # the caller's own address back to them, which they already know,
            # and the hop count as a bare integer, enough to confirm after a
            # deploy that buckets are per-client, without describing the
            # network in front of the app.
            "client": {
                "resolved_ip": _client_ip(),
                "forwarded_hops": clientip.forwarded_hop_count(request.headers),
            },
        })

    @app.route("/api/breach-check", methods=["POST", "OPTIONS"])
    def api_breach_check():
        if request.method == "OPTIONS":
            return ("", 204)
        from services.breach_check import check_incident
        body = _json_body()
        email = validation.email(body.get("email", ""))
        targets = body.get("targets", [])
        if not isinstance(targets, list) or len(targets) > 3:
            raise validation.ValidationError("Invalid breach selection.")
        for target in targets:
            if (not isinstance(target, dict) or not isinstance(target.get("name"), str)
                    or not 1 <= len(target["name"]) <= 120
                    or not isinstance(target.get("breach_date"), str)
                    or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", target["breach_date"])
                    or not isinstance(target.get("match_year", False), bool)):
                raise validation.ValidationError("Invalid breach selection.")
        resp, status = responses.ok(check_incident(email, targets))
        resp.headers["Cache-Control"] = "no-store"
        return resp, status

    from services.discord_lookup import lookup_user as _discord_lookup_user, valid_id as _discord_valid_id
    cached_discord_user = cached("discord_user")(_discord_lookup_user)

    @app.route("/api/discord/user/<user_id>", methods=["GET", "OPTIONS"])
    def api_discord_user(user_id):
        # Public profile fields only (services/discord_lookup.py). The ID is in
        # the path, not personal data: it is the number Discord shows anyone
        # with Developer Mode on.
        if request.method == "OPTIONS":
            return ("", 204)
        if not _discord_valid_id(user_id):
            raise validation.ValidationError("Enter a Discord ID: 15 to 20 digits.")
        result = dict(cached_discord_user(user_id))
        result.pop("status", None)
        resp, status = responses.ok(result)
        resp.headers["Cache-Control"] = "no-store"
        return resp, status

    @app.route("/api/username", methods=["POST", "OPTIONS"])
    def api_username():
        if request.method == "OPTIONS":
            return ("", 204)
        body = _json_body()
        if config.SCAN_OFFLOAD_ENABLED:
            return scan_job_api.handle(sys.modules[__name__], body, streaming=False)
        username = validation.username(body.get("username", ""))
        deep = validation.boolean(body.get("deep"))
        scope = _scope(body)
        if scope in ("full", "extended"):
            from core import plans
            from services.search import _run_full
            key = _cache_key("username_" + scope, username)
            hit = _cache.get(key) if config.CACHE_ENABLED else None
            uid, charged = _admit_scan(scope, hit is not None)
            if hit is not None:
                shown = _standard_response("username", hit, uid, charged)
                return responses.ok({**shown, "history_id": _remember(uid, hit)})
            with _full_slots:
                try:
                    data = _run_full(username, extended=scope == "extended")
                except Exception:
                    plans.refund_full_scan(uid, charged)
                    raise
            if config.CACHE_ENABLED and not data.get("partial"):
                _cache.set(key, data)
            shown = _standard_response("username", data, uid, charged)
            return responses.ok({**shown, "history_id": _remember(uid, data)})
        uid, charged = _admit_scan("standard", False)
        try:
            data = cached_username(username, deep)
        except Exception:
            from core import plans
            plans.refund_full_scan(uid, charged)
            raise
        return responses.ok({**_standard_response("username", data, uid), "history_id": _remember(uid, data)})

    @app.route("/api/username/stream", methods=["POST", "OPTIONS"])
    def api_username_stream():
        """Live username scan streamed as newline-delimited JSON (NDJSON).

        Emits {"type":"progress",...} events during the scan and a final
        {"type":"complete","data":{...}} with the full result. Shares the
        TTL cache with the non-streaming /api/username endpoint.
        """
        if request.method == "OPTIONS":
            return ("", 204)
        from services.search import stream_username

        body = _json_body()
        if config.SCAN_OFFLOAD_ENABLED:
            return scan_job_api.handle(sys.modules[__name__], body, streaming=True)
        username = validation.username(body.get("username", ""))
        deep = validation.boolean(body.get("deep"))
        scope = _scope(body)
        limit = GUEST_VISIBLE_CARDS
        key = (_cache_key("username_" + scope, username) if scope in ("full", "extended")
               else _cache_key("username", username, deep))
        cached_hit = _cache.get(key) if config.CACHE_ENABLED else None
        # Admitted before the response starts, so a refusal is a real
        # 401/402/429 the page can act on, not an error halfway down a stream.
        uid, charged = _admit_scan(scope, cached_hit is not None)
        guest = uid is None

        def generate():
            from core import plans
            guest_seen, guest_visible, preview_locked = set(), [], set()
            if cached_hit is not None:
                shown = _standard_response("username", cached_hit, uid, charged)
                yield json.dumps({"type": "complete", "data": shown,
                                  "history_id": _remember(uid, cached_hit)}) + "\n"
                return
            slot = _full_slots if scope in ("full", "extended") else None
            acquired = False
            events = None
            failed = False
            try:
                if slot is not None:
                    acquired = slot.acquire(blocking=False)
                    while not acquired:
                        yield json.dumps({"type": "progress", "phase": "Queued", "percent": 1,
                                          "detail": "Waiting for a free scan slot…"}) + "\n"
                        acquired = slot.acquire(timeout=5)
                events = stream_username(username, deep, scope)
                for event in events:
                    if event.get("type") == "error":
                        failed = True
                    if event.get("type") == "complete":
                        data = event.get("data")
                        if (config.CACHE_ENABLED and isinstance(data, dict)
                                and data.get("status") != "error" and not data.get("partial")):
                            _cache.set(key, data)
                        event = {**event, "history_id": _remember(uid, data)}
                    if guest:
                        event = _guest_quick_event(event, guest_seen, guest_visible, limit)
                    elif charged == plans.PREVIEW_SOURCE:
                        event = _extended_preview_event(event, preview_locked)
                    if event is not None:
                        yield json.dumps(event) + "\n"
            except Exception:
                failed = True
                raise
            finally:
                # Explicitly close the inner generator before releasing its
                # slot, so disconnect cancellation drains the active probes.
                try:
                    if events is not None:
                        events.close()
                finally:
                    if acquired:
                        slot.release()
                    # Running scans still count on disconnect; scans closed
                    # before obtaining a slot have done no work and are refunded.
                    if charged and (failed or (slot is not None and not acquired)):
                        plans.refund_full_scan(uid, charged)

        resp = Response(stream_with_context(generate()), mimetype="application/x-ndjson")
        resp.headers["Cache-Control"] = "private, no-store"
        resp.headers["X-Accel-Buffering"] = "no"  # disable proxy buffering
        return resp

    @app.route("/api/investigate/stream", methods=["POST", "OPTIONS"])
    def api_investigate_stream():
        """Real investigations, with headings-only guest snapshots as NDJSON."""
        if request.method == "OPTIONS":
            return ("", 204)
        from core import plans, store
        from modules.deep_search_plan import parse_input
        from modules.profile_connections import attach_actions, parse_follow
        from services.deep_search import search
        import queue

        body = _json_body()
        user = _signed_in_user()
        if user:
            if not store.persistent():
                raise AccountsUnavailable()
            account = plans.get_account(user["sub"], user.get("email", ""), user.get("name", ""))
            if not account["deep_search_enabled"]:
                raise NoAllowance(account, "deep_search")
        if "follow_token" in body:
            if user is None:
                raise SignInRequired()
            parsed = parse_follow(body["follow_token"], user["sub"])
        else:
            parsed = parse_input(body.get("query", ""))
        # Paid access continues after pack credits are spent. This feature
        # consumes neither the free daily allowance nor Extended credits.
        if not _full_slots.acquire(blocking=False):
            return responses.error("Deep Search is busy. Try again shortly.", status=429, code="scan_busy")
        try:
            if user is None:
                plans.consume_guest_scan(_client_ip())
        except Exception:
            _full_slots.release()
            raise
        stop = threading.Event()
        events = queue.Queue(maxsize=64)
        done = object()
        receipt = guest_reports.deep({"status": "pending", **parsed}) if user is None else None
        report_token = receipt["guest_access"]["report_token"] if receipt else None

        def emit(event):
            if user and isinstance(event, dict) and event.get("type") in ("partial", "complete"):
                event = {**event, "data": attach_actions(event["data"], user["sub"])}
            if user is None and event is not done:
                kind = event.get("type")
                if kind in ("partial", "complete"):
                    event = {"type": kind, "data": guest_reports.deep(
                        event.get("data"), token=report_token, complete=kind == "complete")}
                elif kind == "progress":
                    event = guest_reports.progress(event, deep_search=True)
                elif kind == "error":
                    guest_reports.failed(report_token)
                    event = {"type": "error", "error": "Deep Search could not complete. Please try again."}
                else:
                    return
            # A slow reader cannot accumulate an unbounded queue of snapshots.
            while not stop.is_set():
                try:
                    events.put(event, timeout=0.2)
                    return
                except queue.Full:
                    continue

        def work():
            try:
                result = search(parsed, emit, stop)
                if stop.is_set():
                    if user is None:
                        guest_reports.deep({**result, "status": "unknown", "partial": True},
                                           token=report_token, complete=False)
                else:
                    _remember(user["sub"] if user else None, result)
                    emit({"type": "complete", "data": result})
            except Exception:
                emit({"type": "error", "error": "Deep Search could not complete. Please try again."})
            finally:
                _full_slots.release()
                emit(done)

        def generate():
            try:
                if receipt:
                    yield json.dumps({"type": "partial", "data": receipt}) + "\n"
                while True:
                    try:
                        event = events.get(timeout=5)
                    except queue.Empty:
                        yield json.dumps({"type": "heartbeat"}) + "\n"
                        continue
                    if event is done:
                        return
                    yield json.dumps(event) + "\n"
            finally:
                stop.set()

        try:
            threading.Thread(target=work, daemon=True).start()
        except Exception:
            _full_slots.release()
            raise
        resp = Response(stream_with_context(generate()), mimetype="application/x-ndjson")
        resp.headers["Cache-Control"] = "no-store"
        resp.headers["X-Accel-Buffering"] = "no"
        return resp

    @app.route("/api/guest-reports/reveal", methods=["POST", "OPTIONS"])
    def api_guest_report_reveal():
        """Reveal the already-run report after authentication, without a rescan."""
        if request.method == "OPTIONS":
            return ("", 204)
        user = _require_user()
        token = _json_body().get("report_token")
        report = guest_reports.read(token)
        if report is None:
            return responses.error("This guest report has expired or is no longer available. Run a new scan.",
                                   status=410, code="guest_report_expired")
        if report["tool"] == "deep_search":
            from core import plans, store
            if not store.persistent():
                raise AccountsUnavailable()
            account = plans.get_account(user["sub"], user.get("email", ""), user.get("name", ""))
            if not account["deep_search_enabled"]:
                raise NoAllowance(account, "deep_search")
        # Bind only after the entitlement check so upgrading the same account
        # can reveal the existing paid report, without repeating the lookup.
        report = guest_reports.read(token, user["sub"])
        if report is None:
            return responses.error("This guest report is no longer available to this account.",
                                   status=410, code="guest_report_expired")
        if report["tool"] == "deep_search":
            from modules.profile_connections import attach_actions
            report["data"] = attach_actions(report["data"], user["sub"])
        return responses.ok(report)

    @app.route("/api/fullname", methods=["POST", "OPTIONS"])
    def api_fullname():
        if request.method == "OPTIONS":
            return ("", 204)
        body = _json_body()
        user = _signed_in_user()
        name = validation.full_name(body.get("full_name", ""))
        deep = validation.boolean(body.get("deep"))
        return responses.ok(_standard_response("fullname", cached_fullname(name, deep), user))

    @app.route("/api/email", methods=["POST", "OPTIONS"])
    def api_email():
        if request.method == "OPTIONS":
            return ("", 204)
        body = _json_body()
        email = validation.email(body.get("email", ""))
        # Email results are free for every visitor, including callers with a
        # stale sign-in token. Process live without guest reveal retention,
        # shared application caching, account history or scan allowances.
        check_linked = validation.boolean(body.get("check_linked_accounts"), default=False)
        return responses.ok(scan_email(email, check_linked_accounts=check_linked))

    @app.route("/api/email/public-profiles", methods=["POST", "OPTIONS"])
    def api_email_public_profiles():
        if request.method == "OPTIONS":
            return ("", 204)
        from services.email_public_profiles import lookup_public_profiles
        email = validation.email(_json_body().get("email", ""))
        return responses.ok(lookup_public_profiles(email))

    @app.route("/api/email/linkedin-public", methods=["POST", "OPTIONS"])
    def api_email_linkedin_public():
        if request.method == "OPTIONS":
            return ("", 204)
        from services.email_linkedin_public import lookup_linkedin_public
        email = validation.email(_json_body().get("email", ""))
        return responses.ok(lookup_linkedin_public(email))

    @app.route("/api/email/photo", methods=["GET", "OPTIONS"])
    def api_email_photo():
        if request.method == "OPTIONS":
            return ("", 204)
        from modules.email_photos import PhotoError, fetch_public_photo
        try:
            photo = fetch_public_photo(request.args.get("url", ""))
        except PhotoError as exc:
            return responses.error("Public profile photo unavailable.", exc.status, exc.code)
        return Response(photo.body, content_type=photo.content_type, headers={
            "Cache-Control": "private, no-store", "Content-Disposition": "inline",
        })

    @app.route("/api/email/accounts", methods=["POST", "OPTIONS"])
    def api_email_accounts():
        if request.method == "OPTIONS":
            return ("", 204)
        from services.email import scan_registered_accounts_summary
        email = validation.email(_json_body().get("email", ""))
        return responses.ok(scan_registered_accounts_summary(email))

    @app.route("/api/domain", methods=["POST", "OPTIONS"])
    def api_domain():
        if request.method == "OPTIONS":
            return ("", 204)
        user = _signed_in_user()
        domain = validation.domain(_json_body().get("domain", ""))
        return responses.ok(_standard_response("domain", cached_domain(domain), user))

    @app.route("/api/dns", methods=["POST", "OPTIONS"])
    def api_dns():
        if request.method == "OPTIONS":
            return ("", 204)
        user = _signed_in_user()
        body = _json_body()
        domain = validation.domain(body.get("domain", ""), strip_www=body.get("exact_host") is not True)
        return responses.ok(_standard_response("dns", cached_dns(domain), user))

    @app.route("/api/whois", methods=["POST", "OPTIONS"])
    def api_whois():
        if request.method == "OPTIONS":
            return ("", 204)
        user = _signed_in_user()
        domain = validation.domain(_json_body().get("domain", ""))
        return responses.ok(_standard_response("whois", cached_whois(domain), user))

    @app.route("/api/ip", methods=["POST", "OPTIONS"])
    def api_ip():
        if request.method == "OPTIONS":
            return ("", 204)
        user = _signed_in_user()
        ip = validation.ip_address(_json_body().get("ip", ""))
        return responses.ok(_standard_response("ip", cached_ip(ip), user))

    @app.route("/api/subdomains", methods=["POST", "OPTIONS"])
    def api_subdomains():
        if request.method == "OPTIONS":
            return ("", 204)
        _require_user()
        domain = validation.domain(_json_body().get("domain", ""))
        return responses.ok(cached_subdomains(domain))

    @app.route("/api/image", methods=["POST", "OPTIONS"])
    def api_image():
        if request.method == "OPTIONS":
            return ("", 204)
        body = _json_body()
        user = _signed_in_user()
        url = validation.image_url(body.get("image_url", ""))
        deep = validation.boolean(body.get("deep"))
        return responses.ok(_standard_response("image", cached_image(url, deep), user))

    @app.route("/api/enrich", methods=["POST", "OPTIONS"])
    def api_enrich():
        """
        Profile detail for one platform and handle.

        For clients that a platform refuses to answer. The Android sweep runs
        on-device by design, but Instagram blocks by address and a phone that
        has been refused cannot recover on its own, so it asks the server,
        which is usually not the address being refused. Public unauthenticated
        access is strictly limited to PUBLIC_ENRICH_PLATFORMS with tight
        per-IP rate limiting and zero scan storage.
        """
        if request.method == "OPTIONS":
            return ("", 204)
        body = _json_body()
        platform = validation.platform_name(body.get("platform", ""))
        handle = validation.username(body.get("username", ""))
        if platform in PUBLIC_ENRICH_PLATFORMS:
            user = _signed_in_user()
            if user is None and config.RATE_LIMIT_ENABLED:
                allowed, retry_after = _public_enrich_limiter.check(_client_ip())
                if not allowed:
                    resp = responses.error(
                        "Enrichment rate limit exceeded. Please slow down and try again shortly.",
                        status=429, code="rate_limited",
                    )
                    resp[0].headers["Retry-After"] = str(retry_after)
                    return resp
        else:
            _require_user()
        return responses.ok(cached_enrich(platform, handle))

    @app.route("/api/wayback", methods=["POST", "OPTIONS"])
    def api_wayback():
        """
        Archive history for a single URL, asked for one result at a time.

        Deliberately not folded into the username scan: the CDX index takes
        ~10s for a cold key and rate-limits under fan-out, so twenty parallel
        lookups return 429s and nothing else. Caching matters more here than
        anywhere, a repeat lookup costs the user nothing and costs
        archive.org nothing.
        """
        if request.method == "OPTIONS":
            return ("", 204)
        _require_user()
        url = validation.page_url(_json_body().get("url", ""))
        history = {k: v for k, v in cached_wayback(url).items() if k != "status"}
        return responses.ok({"url": url, "history": history})

    # ── Accounts & billing ───────────────────────────────────────

    @app.route("/api/photo-check", methods=["GET", "POST", "OPTIONS"])
    def api_photo_check():
        """MyOSINT Pro: pages that show a copy of one uploaded photo.

        GET says what this account may do. POST takes the image bytes with an
        image content type, which a plain cross-site form cannot send, so the
        browser still has to ask permission first, as it does for JSON.
        """
        from services import photo_check
        if not config.PHOTO_CHECK_ENABLED:
            return responses.error("Not found.", status=404, code="not_found")
        if request.method == "OPTIONS":
            return ("", 204)
        from core import plans, store
        if request.method == "POST":
            if not photo_check.origin_allowed(request.headers.get("Origin")):
                return responses.error("This tool is only available on MyOSINT.", status=403, code="wrong_site")
            if request.mimetype not in photo_check.IMAGE_TYPES:
                return responses.error("Use a JPEG, PNG or WebP photo.", status=415, code="photo_type")
        user = _signed_in_user()
        if user is None:
            if request.method == "POST":
                raise SignInRequired()
            return responses.ok(photo_check.allowance(None, None))
        if not store.persistent():
            raise AccountsUnavailable()
        account = plans.get_account(user["sub"], user.get("email", ""), user.get("name", ""))
        if request.method == "GET":
            return responses.ok(photo_check.allowance(user, account))
        if account["tier"] != "pro" and not photo_check.is_tester(user):
            raise NoAllowance(account, "photo_check")
        # Only this route accepts more than the global body limit, and only now
        # that the account is known to be allowed.
        request.max_content_length = photo_check.MAX_IMAGE_BYTES
        try:
            result = photo_check.run(user, request.get_data(cache=False))
        except photo_check.PhotoCheckError as exc:
            return responses.error(str(exc), status=exc.status, code=exc.code)
        return responses.ok({**result, "allowance": photo_check.allowance(user, account)})

    @app.route("/api/plans")
    def api_plans():
        """Public: tiers, limits, and whether sign-in and payments are live."""
        from core import paypal, plans, razorpay, store, subscriptions
        return responses.ok({
            # Only ever true on a local development server; see config.py.
            "dev_test_account": config.DEV_TEST_ACCOUNT,
            # Web sign-in config, so one Render setting switches accounts on
            # without a frontend rebuild. Every value here is public.
            "firebase": {
                "apiKey": config.FIREBASE_WEB_API_KEY,
                "appId": config.FIREBASE_WEB_APP_ID,
                "projectId": config.FIREBASE_PROJECT_ID,
                "authDomain": f"{config.FIREBASE_PROJECT_ID}.firebaseapp.com",
            } if config.FIREBASE_WEB_API_KEY and store.persistent() else None,
            "accounts_enabled": store.persistent(),
            "payments_enabled": False,  # Retired one-time scan packs.
            "subscriptions": subscriptions.offers(),
            "passes": [{"id": plan_id, "days": offer["days"], "provider": provider,
                        "currency": currency, "amount": plans.pass_amount(plan_id, provider, paypal.site_host()),
                        "enabled": subscriptions.enabled(provider)}
                       for provider, currency in (("paypal", "USD"), ("razorpay", "INR"))
                       for plan_id, offer in plans.PASSES.items()],
            # Keep the capability keys for older clients. No pack offers.
            "international_payments": {"enabled": False},
            "paypal_payments": {"enabled": False, "environment": config.PAYPAL_ENV},
            "razorpay_key_id": config.RAZORPAY_KEY_ID if razorpay.enabled() else None,
            "limits": {
                "standard_platforms": plans.STANDARD_PLATFORMS,
                "full_platforms": plans.FULL_PLATFORMS,
                "extended_platforms": plans.EXTENDED_PLATFORMS,
                "guest_scans_per_day": plans.GUEST_SCANS_PER_DAY,
                "free_full_scans_total": None,
                "full_scans_unlimited": False,
                "free_standard_scans_per_day": plans.FREE_STANDARD_SCANS_PER_DAY,
                "paid_standard_scans_unlimited": True,
                "daily_reset_timezone": "UTC",
                "full_results_require_sign_in": True,
            },
            "plans": subscriptions.offers(),
        })

    @app.route("/api/match-choices", methods=["GET", "POST", "OPTIONS"])
    def api_match_choices():
        if request.method == "OPTIONS":
            return ("", 204)
        from core import match_choices, store
        user = _require_user()
        if not store.persistent():
            raise AccountsUnavailable()
        if request.method == "POST":
            body = request.get_json(silent=True)
            if not isinstance(body, dict):
                return responses.error("Expected a JSON object.", status=400, code="invalid_request")
            try:
                saved = match_choices.save(user["sub"], body.get("url"), body.get("choice"), body.get("cleanup"))
            except ValueError as exc:
                return responses.error(str(exc), status=400, code="invalid_request")
            return responses.ok({"choices": saved})
        return responses.ok({"choices": match_choices.choices(user["sub"])})

    @app.route("/api/history", methods=["GET", "DELETE", "OPTIONS"])
    def api_history():
        """The signed-in user's saved scans, newest first. DELETE clears all."""
        if request.method == "OPTIONS":
            return ("", 204)
        from core import history, store
        user = _require_user()
        if not store.persistent():
            raise AccountsUnavailable()
        if request.method == "DELETE":
            history.clear(user["sub"])
            return responses.ok({"scans": []})
        return responses.ok({"scans": history.list_scans(user["sub"])})

    @app.route("/api/history/<scan_id>", methods=["GET", "DELETE", "OPTIONS"])
    def api_history_item(scan_id):
        """One saved scan, only ever the caller's own."""
        if request.method == "OPTIONS":
            return ("", 204)
        from core import history, store
        user = _require_user()
        if not store.persistent():
            raise AccountsUnavailable()
        try:
            if request.method == "DELETE":
                history.delete(user["sub"], scan_id)
                return responses.ok({"deleted": scan_id})
            return responses.ok({"scan": history.get(user["sub"], scan_id)})
        except history.NotFound:
            return responses.error("No such scan.", status=404, code="not_found")

    @app.route("/api/me")
    def api_me():
        from core import plans, signin_log, store
        user = _require_user()
        if not store.persistent():
            raise AccountsUnavailable()
        signin_log.record(user)
        return responses.ok({"account": plans.get_account(
            user["sub"], user.get("email", ""), user.get("name", ""))})

    @app.route("/api/trial-steps", methods=["POST", "OPTIONS"])
    def trial_steps():
        """Optional MyOSINT UI signals only. Billing records remain authoritative."""
        if request.method == "OPTIONS":
            return ("", 204)
        import time
        from core import store
        if request.headers.get("Origin") not in ("https://www.myosintapp.com", "https://myosintapp.com"):
            return ("", 403)
        user = _require_user()
        body = _json_body()
        stages = ("eligible", "offer_seen", "trial_clicked", "plans_clicked", "pricing_viewed",
                  "trial_landed", "review_opened", "terms_checked", "terms_unchecked",
                  "continue_clicked", "review_closed", "provider_opened", "provider_dismissed",
                  "provider_failed", "checkout_error", "review_unavailable")
        if (not isinstance(body, dict) or set(body) != {"step"} or body["step"] not in stages
                or any(c in user["sub"] for c in "/.#$[]")):
            return ("", 400)
        if not store.persistent():
            raise AccountsUnavailable()
        # Bounded to one server timestamp per step and account. Never write
        # client-provided identifiers, search data, payment data or free text.
        store.store.set(f"web/analytics/myosint_steps/{user['sub']}/{body['step']}", int(time.time() * 1000))
        return ("", 204)

    @app.route("/api/billing/checkout-outcome", methods=["POST", "OPTIONS"])
    def api_checkout_outcome():
        """What only the browser sees: the payment window closed or failed.

        MyOSINT asks before measuring checkout (/api/trial-steps), so reports
        from any site other than myrecon.xyz are refused here.
        """
        if request.method == "OPTIONS":
            return ("", 204)
        from core import checkout_log, paypal, store
        if paypal.site_host() != "myrecon.xyz":
            return ("", 403)
        user = _require_user()
        if not store.persistent():
            raise AccountsUnavailable()
        return ("", 204 if checkout_log.from_browser(user["sub"], _json_body()) else 400)

    @app.route("/api/billing/pass", methods=["POST", "OPTIONS"])
    def api_billing_pass():
        """Start a one-time Pro pass. The price and the buyer come from here."""
        if request.method == "OPTIONS":
            return ("", 204)
        from core import checkout_log, paypal, plans, razorpay, subscriptions
        user = _require_user()
        body = _json_body()
        plan_id, provider = body.get("plan"), body.get("provider")
        if plan_id not in plans.PASSES or provider not in ("paypal", "razorpay"):
            raise validation.ValidationError("Unknown Pro pass.")
        record = functools.partial(checkout_log.record, user["sub"], plan=plan_id,
                                   provider=provider, method=provider)
        if not subscriptions.enabled(provider):
            record("rejected", error=ValueError("This checkout is temporarily unavailable."))
            return responses.error("This checkout is temporarily unavailable.", status=503,
                                   code="payments_unavailable")
        try:
            subscriptions.close_overdue(user["sub"], body.get("replace_overdue") is True)
            plans.check_pass_purchase(user["sub"])
            if provider == "paypal":
                order = paypal.pass_checkout(user["sub"], plan_id)
                record("created", reference=order["order_id"])
                return responses.ok(order)
            amount = plans.pass_amount(plan_id, provider, paypal.site_host())
            order = razorpay.create_order(amount, "pass_" + uuid.uuid4().hex,
                                          {"uid": user["sub"], "plan": plan_id, "site": paypal.site_host()})
            record("created", reference=order["id"])
            return responses.ok({"order_id": order["id"], "key_id": config.RAZORPAY_KEY_ID,
                                 "amount": amount, "currency": "INR"})
        except ValueError as exc:
            record("rejected", error=exc)
            raise validation.ValidationError(str(exc)) from exc
        except (paypal.PayPalError, razorpay.RazorpayError) as exc:
            record("provider_error", error=exc)
            log.error("One-time pass checkout failed: %s", exc)
            return responses.error("The payment provider is unavailable. Nothing was charged. Please try again.",
                                   status=502, code="provider_unavailable")
        except Exception as exc:
            record("server_error", error=exc)
            raise

    @app.route("/api/billing/order", methods=["POST", "OPTIONS"])
    def api_billing_order():
        if request.method == "OPTIONS":
            return ("", 204)
        return responses.error("One-time sales have ended. See Pro subscriptions on the pricing page.", status=410)

    @app.route("/api/billing/paypal/quotes", methods=["GET", "OPTIONS"])
    @app.route("/api/billing/paypal/order", methods=["POST", "OPTIONS"])
    @app.route("/api/billing/buymeacoffee/checkout", methods=["POST", "OPTIONS"])
    def api_retired_pack():
        if request.method == "OPTIONS":
            return ("", 204)
        _require_user()
        return responses.error("One-time sales have ended. See Pro subscriptions on the pricing page.",
                               status=410, code="pack_retired")

    @app.route("/api/billing/paypal/capture", methods=["POST", "OPTIONS"])
    def api_paypal_capture():
        if request.method == "OPTIONS":
            return ("", 204)
        from core import paypal, plans
        user = _require_user()
        if not paypal.configured():
            return responses.error("PayPal checkout is unavailable.", status=503,
                                   code="payments_unavailable")
        body = _json_body()
        try:
            result = paypal.settle(body.get("order_id"), uid=user["sub"], capture=True)
            return responses.ok({**result, "account": plans.get_account(user["sub"])})
        except ValueError as exc:
            raise validation.ValidationError(str(exc)) from exc
        except paypal.PayPalError as exc:
            from core import checkout_log
            checkout_log.record(user["sub"], "confirm_error", provider="paypal", error=exc, once="confirm")
            return responses.error("Could not confirm PayPal payment. Try again; do not pay twice.",
                                   status=502, code="paypal_unavailable")

    @app.route("/api/billing/paypal/webhook", methods=["POST"])
    def api_paypal_webhook():
        from core import paypal
        if not paypal.configured():
            return responses.error("PayPal is unavailable.", status=503)
        try:
            result = paypal.webhook(_json_body(), request.headers)
            return responses.ok(result)
        except ValueError:
            return responses.error("Invalid PayPal webhook.", status=400)
        except paypal.PayPalError:
            return responses.error("PayPal confirmation unavailable. Retry later.", status=502)

    @app.route("/api/billing/buymeacoffee/status", methods=["POST", "OPTIONS"])
    def api_bmc_status():
        if request.method == "OPTIONS":
            return ("", 204)
        from core import buymeacoffee
        user = _require_user()
        body = _json_body()
        if not isinstance(body, dict):
            raise validation.ValidationError("Invalid activation code.")
        try:
            result = buymeacoffee.payment_status(user["sub"], body.get("activation_code"))
        except ValueError as exc:
            raise validation.ValidationError(str(exc)) from exc
        if result is None:
            return responses.error("Payment record not found. If you paid, contact support with your receipt.",
                                   status=404, code="checkout_not_found")
        return responses.ok(result)

    @app.route("/api/billing/buymeacoffee/webhook", methods=["POST"])
    def api_bmc_webhook():
        from core import buymeacoffee
        if not buymeacoffee.webhook_configured():
            return responses.error("Payment confirmation is unavailable.", status=503,
                                   code="payments_unavailable")
        if request.content_length and request.content_length > config.MAX_BODY_BYTES:
            raise PayloadTooLarge()
        raw = request.get_data(cache=True)
        if not buymeacoffee.signature_ok(raw, request.headers.get("x-signature-sha256", "")):
            return responses.error("Bad signature.", status=400, code="bad_signature")
        try:
            event = json.loads(raw)
        except ValueError:
            return responses.error("Bad payload.", status=400, code="bad_payload")
        applied = buymeacoffee.settle(event)
        if not applied and isinstance(event, dict) and event.get("live_mode") is True:
            log.warning("Buy Me a Coffee event was not applied: type=%s id=%s",
                        event.get("type"), event.get("event_id"))
        return responses.ok({"received": True, "applied": applied})

    def _grant_from_order(order_id: str, expect_uid=None) -> bool:
        """
        Apply the pass an order paid for. Who gets it and which plan are read
        from the order's notes, which only this server writes, never from
        anything the browser sent.
        """
        from core import checkout_log, plans, razorpay
        if not order_id.startswith("order_") or len(order_id) > 40:
            return False
        order = razorpay.fetch_order(order_id)
        notes = order.get("notes") or {}
        uid, plan_id = notes.get("uid"), notes.get("plan")
        price = {**{key: plan["price_inr"] * 100 for key, plan in (plans.LEGACY_PACKS | plans.LEGACY_PLANS).items()},
                 **{key: plans.pass_amount(key, "razorpay", notes.get("site")) for key in plans.PASSES}}
        if order.get("status") != "paid" or plan_id not in price or not uid:
            return False
        if expect_uid is not None and uid != expect_uid:
            return False
        if int(order.get("amount_paid", 0)) < price[plan_id]:
            return False
        if plans.grant_pass(uid, plan_id, order_id):
            checkout_log.record(uid, "approved", plan=plan_id, provider="razorpay", method="razorpay",
                                reference=order_id, once=order_id, site=notes.get("site"))
        return True

    @app.route("/api/billing/verify", methods=["POST", "OPTIONS"])
    def api_billing_verify():
        if request.method == "OPTIONS":
            return ("", 204)
        from core import plans, razorpay
        user = _require_user()
        body = _json_body()
        order_id = str(body.get("razorpay_order_id", ""))
        payment_id = str(body.get("razorpay_payment_id", ""))
        signature = str(body.get("razorpay_signature", ""))
        if not (order_id and payment_id and signature):
            return responses.error("Missing payment fields.", status=400,
                                   code="payment_fields_missing")
        if not razorpay.payment_signature_ok(order_id, payment_id, signature):
            return responses.error("Payment could not be verified.", status=400,
                                   code="payment_unverified")
        try:
            applied = _grant_from_order(order_id, expect_uid=user["sub"])
        except razorpay.RazorpayError as exc:
            # The signature already proves the payment; the webhook (or a
            # retry) applies the pass once Razorpay answers again.
            log.error("Razorpay order fetch failed during verify: %s", exc)
            applied = False
        # Not applied with a good signature means Razorpay has not marked the
        # order paid yet; the webhook applies it when capture finishes.
        return responses.ok({"applied": applied, "pending": not applied,
                             "account": plans.get_account(user["sub"])})

    @app.route("/api/billing/webhook", methods=["POST"])
    def api_billing_webhook():
        """Razorpay's server-to-server notice. Only the signature is trusted."""
        from core import razorpay
        if request.content_length and request.content_length > config.MAX_BODY_BYTES:
            raise PayloadTooLarge()
        raw = request.get_data(cache=True)
        if not razorpay.webhook_signature_ok(raw, request.headers.get("X-Razorpay-Signature", "")):
            return responses.error("Bad signature.", status=400, code="bad_signature")
        try:
            event = json.loads(raw or b"{}")
        except ValueError:
            return responses.error("Bad payload.", status=400, code="bad_payload")
        if str(event.get("event", "")).startswith("subscription."):
            from core import subscriptions
            return responses.ok(subscriptions.webhook("razorpay", event))
        payload = event.get("payload") or {}
        order_id = (((payload.get("order") or {}).get("entity") or {}).get("id")
                    or ((payload.get("payment") or {}).get("entity") or {}).get("order_id"))
        if event.get("event") in ("order.paid", "payment.captured") and order_id:
            _grant_from_order(order_id)
        # 200 once the signature checks out, whatever happened, or Razorpay
        # retries the same event for a day.
        return responses.ok({"received": True})


# ── Error handling ───────────────────────────────────────────────

def _register_errors(app: Flask) -> None:
    @app.errorhandler(validation.ValidationError)
    def on_validation_error(err):
        return responses.error(str(err), status=422, code="invalid_input")

    @app.errorhandler(AuthError)
    def on_auth_error(err):
        return responses.error(str(err), status=401, code="auth_invalid")

    @app.errorhandler(SignInRequired)
    def on_sign_in_required(_err):
        return responses.error(
            "Sign in to run Standard and Extended scans and use account features.",
            status=401, code="sign_in_required",
        )

    @app.errorhandler(AccountsUnavailable)
    def on_accounts_unavailable(_err):
        return responses.error(
            "Account features are not switched on yet. Guest Quick scans still work.",
            status=503, code="accounts_unavailable",
        )

    @app.errorhandler(GuestLimit)
    def on_guest_limit(_err):
        return responses.error(
            f"Guests get {config.GUEST_SCANS_PER_DAY} scans a day. "
            "Sign in free to keep going.",
            status=429, code="guest_limit",
        )

    @app.errorhandler(NoAllowance)
    def on_no_allowance(err):
        if err.scope == "deep_search":
            message = "Deep Search is included with Pro. Sign in with your Pro account, or see the pricing page for plans and one-time passes."
        elif err.scope == "photo_check":
            message = "Photo Search is included with Pro. See the pricing page for plans and one-time passes."
        elif err.scope == "extended":
            message = "Extended scans across 3,000+ platforms are included with Pro. See the pricing page for plans and one-time passes."
        else:
            message = "Standard 560+ platform scans are free after sign-in."
        return jsonify({
            "status": "error", "code": "upgrade_required", "scope": err.scope,
            "error": message,
            "account": err.entitlements,
        }), 402

    @app.errorhandler(StandardLimit)
    def on_standard_limit(err):
        from core import plans
        return jsonify({
            "status": "error", "code": "standard_daily_limit", "scope": "full",
            "error": f"You have used today's {plans.FREE_STANDARD_SCANS_PER_DAY} free standard scans. They reset at midnight UTC. Pro includes unlimited standard scans.",
            "account": err.entitlements,
        }), 429

    @app.errorhandler(404)
    def on_404(_err):
        return responses.error("Not found.", status=404, code="not_found")

    @app.errorhandler(405)
    def on_405(_err):
        return responses.error("Method not allowed.", status=405, code="method_not_allowed")

    @app.errorhandler(413)
    def on_413(_err):
        return responses.error(
            "Request body is too large.", status=413, code="payload_too_large"
        )

    @app.errorhandler(PayloadTooLarge)
    def on_payload_too_large(_err):
        return responses.error(
            "Request body is too large.", status=413, code="payload_too_large"
        )

    @app.errorhandler(UnsupportedMediaType)
    def on_unsupported_media_type(_err):
        return responses.error(
            "Requests must be sent with Content-Type: application/json.",
            status=415, code="unsupported_media_type",
        )

    @app.errorhandler(Exception)
    def on_unexpected(err):
        log.error("Unhandled API error (%s)", type(err).__name__)
        return responses.error(
            "An unexpected error occurred. Please try again.",
            status=500, code="server_error",
        )


app = create_app()


if __name__ == "__main__":
    # config.DEBUG is already forced off when FLASK_ENV=production; binding to
    # localhost in that case too means a stray `python app.py` on a server is
    # not also an exposed port.
    host = "0.0.0.0" if config.DEBUG else "127.0.0.1"
    app.run(host=host, port=config.PORT, debug=config.DEBUG)
