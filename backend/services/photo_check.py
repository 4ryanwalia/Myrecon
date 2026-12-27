"""Photo Search: which public pages show this same picture?

A signed-in Pro account sends one photo. We pass it to Google Lens through
SerpApi and return only the pages that carry a copy of that picture.

Deliberate limits:
  * exact copies only. The "visual matches" mode returns lookalike people, and
    naming a stranger from their face is not something this product does;
  * the photo is never written to disk, the account store or a log. It is held
    in memory for the length of the request;
  * SerpApi takes its key in the query string, so exception text and URLs must
    never be logged or returned. Everything here raises PhotoCheckError with
    `from None`;
  * searches are scarce (a few hundred a month for the whole site), so each
    account waits between two searches and a failed search is given back.
"""

import logging
import math
import re
import threading
import time
from urllib.parse import urlsplit

import requests

import config
from core import store as _store
from data.profile_urls import PROFILE_PATHS, profile_handle

log = logging.getLogger("myrecon.photo_check")

# SerpApi refuses anything above 500 KB. The page shrinks photos first.
MAX_IMAGE_BYTES = 500_000
# Per group. A popular picture has hundreds of web pages, and one shared cap
# would let a long social list push every web page out.
MAX_PER_KIND = 40
IMAGE_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}

_UPLOAD_URL = "https://serpapi.com/image"
_SEARCH_URL = "https://serpapi.com/search.json"
_ACCOUNT_URL = "https://serpapi.com/account.json"
_HEADERS = {"User-Agent": "MyOSINT-photo-check/1.0"}

_SITE_ORIGINS = frozenset({"https://www.myosintapp.com", "https://myosintapp.com"})
_LEFT_TTL = 30
_left_lock = threading.Lock()
_left = {"at": 0.0, "value": None}


class PhotoCheckError(Exception):
    """A refusal or failure that is safe to show to the visitor."""

    def __init__(self, message, code, status):
        super().__init__(message)
        self.code = code
        self.status = status


def _unavailable():
    return PhotoCheckError(
        "The photo search could not be completed. It was not counted. Please try again shortly.",
        "photo_check_failed", 502)


def _used_up():
    return PhotoCheckError(
        "Photo Search is full for this month. You can still search the photo on Google Lens for free.",
        "photo_searches_used_up", 503)


# ── Who may use it ───────────────────────────────────────────────

def origin_allowed(origin) -> bool:
    """MyOSINT only. A development server also accepts its own local pages."""
    if origin in _SITE_ORIGINS:
        return True
    if config.IS_PRODUCTION or origin not in config.ALLOWED_ORIGINS:
        return False
    return urlsplit(origin).hostname in ("localhost", "127.0.0.1")


def is_tester(user) -> bool:
    """An address listed in PHOTO_CHECK_TESTER_EMAILS, proved by Google."""
    email = str((user or {}).get("email") or "").strip().lower()
    if not email or email not in config.PHOTO_CHECK_TESTER_EMAILS:
        return False
    if user.get("email_verified") is True:
        return True
    return config.DEV_TEST_ACCOUNT and user.get("sub") == "dev-test-user"


# ── One search at a time ─────────────────────────────────────────

def _now_ms() -> int:
    return int(time.time() * 1000)


def _usage_path(uid: str) -> str:
    # Its own record, so a photo search can never overwrite a payment. It also
    # outlives a trial: the wait carries on when the same account starts to pay.
    return f"web/photo_usage/{uid}"


def _seconds_after(record, now: int) -> int:
    wait = config.PHOTO_CHECK_WAIT_DAYS * 86_400_000
    left = int((record or {}).get("last", 0)) + wait - now
    return max(0, math.ceil(min(left, wait) / 1000))


def wait_seconds(uid: str) -> int:
    """Seconds until this account may search again. 0 means now."""
    return _seconds_after(_store.store.get(_usage_path(uid)), _now_ms())


def wait_text(seconds: int) -> str:
    """Rounded up, so nobody is told to come back too early."""
    size, name = (86_400, "day") if seconds > 86_400 else (3_600, "hour")
    count = max(1, math.ceil(seconds / size))
    return f"{count} {name}{'' if count == 1 else 's'}"


def _reserve(uid: str) -> int:
    """Start this account's wait. Returns the mark that `_refund` needs."""
    now, refused = _now_ms(), []

    def fn(cur):
        refused.clear()  # a conflicting write runs this again
        left = _seconds_after(cur, now)
        if left:
            refused.append(left)
            return cur
        return {"last": now}

    _store.store.transaction(_usage_path(uid), fn)
    if refused:
        raise PhotoCheckError(f"{wait_text(refused[0])} left until your next photo search.", "photo_wait", 429)
    return now


def _refund(uid: str, mark: int) -> None:
    try:
        # Only this request's own mark. A later search must keep its wait.
        _store.store.transaction(
            _usage_path(uid), lambda cur: None if cur and cur.get("last") == mark else cur)
    except Exception as exc:
        log.warning("Photo search refund failed (%s)", type(exc).__name__)


def allowance(user, account) -> dict:
    """What the page shows before a photo is chosen. `user` None is a guest."""
    if user is None:
        return {"allowed": False, "reason": "sign_in_required"}
    if is_tester(user):
        return {"allowed": True, "unlimited": True, "wait_seconds": 0, "site_searches_left": searches_left()}
    if account["tier"] != "pro":
        return {"allowed": False, "reason": "upgrade_required"}
    return {"allowed": True, "unlimited": False, "wait_seconds": wait_seconds(user["sub"])}


# ── The picture ──────────────────────────────────────────────────

def image_type(data: bytes):
    """The type the bytes really are. The declared type is only a claim."""
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _checked_type(data: bytes) -> str:
    if not data:
        raise PhotoCheckError("Choose a photo first.", "photo_missing", 422)
    if len(data) > MAX_IMAGE_BYTES:
        raise PhotoCheckError("This photo is too large. Use one under 500 KB.", "photo_too_large", 413)
    kind = image_type(data)
    if kind is None:
        raise PhotoCheckError("Use a JPEG, PNG or WebP photo.", "photo_type", 422)
    return kind


# ── SerpApi ──────────────────────────────────────────────────────

def _call(method, url, timeout, **kwargs):
    """One request, returning (status, dict). Never leaks the key on failure."""
    try:
        resp = requests.request(method, url, timeout=timeout, headers=_HEADERS,
                                allow_redirects=False, **kwargs)
        body = resp.json()
    except (requests.RequestException, ValueError) as exc:
        log.warning("Photo Search provider unreachable (%s)", type(exc).__name__)
        raise _unavailable() from None
    return resp.status_code, body if isinstance(body, dict) else {}


def searches_left(fresh=False):
    """Searches the whole site has left this month, or None when unknown. Free to ask."""
    with _left_lock:
        if not fresh and _left["value"] is not None and time.monotonic() - _left["at"] < _LEFT_TTL:
            return _left["value"]
    try:
        status, body = _call("GET", _ACCOUNT_URL, 10, params={"api_key": config.PHOTO_CHECK_SERPAPI_KEY})
    except PhotoCheckError:
        return None
    value = body.get("total_searches_left")
    if status != 200 or isinstance(value, bool) or not isinstance(value, int):
        return None
    with _left_lock:
        _left.update(at=time.monotonic(), value=value)
    return value


def _forget_left():
    with _left_lock:
        _left.update(at=0.0, value=None)


def _refuse(status, body):
    """Turn a provider refusal into something safe to show."""
    text = str(body.get("error") or "").lower()
    log.warning("Photo Search provider refused (HTTP %s)", status)
    if "run out of searches" in text or "searches per month" in text:
        return _used_up()
    return _unavailable()


def _find_copies(data: bytes, kind: str) -> list:
    key = config.PHOTO_CHECK_SERPAPI_KEY
    status, body = _call("POST", _UPLOAD_URL, 25, data={"api_key": key},
                         files={"image": (f"photo.{IMAGE_TYPES[kind]}", data, kind)})
    image_id = body.get("image_id")
    if status != 200 or not isinstance(image_id, str) or not image_id:
        raise _refuse(status, body)
    status, body = _call("GET", _SEARCH_URL, 70, params={
        "engine": "google_lens", "type": "exact_matches", "image_id": image_id,
        "hl": "en", "safe": "active", "api_key": key})
    found = body.get("exact_matches")
    if status == 200 and isinstance(found, list):
        return found
    # A finished search with nothing in it arrives as an `error` sentence.
    finished = (body.get("search_metadata") or {}).get("status") == "Success"
    if status == 200 and finished and (not body.get("error") or "any results" in str(body["error"])):
        return []
    raise _refuse(status, body)


# ── Results ──────────────────────────────────────────────────────

def _text(value, limit) -> str:
    return " ".join(str(value).split())[:limit] if isinstance(value, (str, int)) else ""


def _web_url(value):
    if not isinstance(value, str) or len(value) > 2048 or any(c.isspace() or c == "\\" for c in value):
        return None
    try:
        parts = urlsplit(value)
        host = parts.hostname
    except ValueError:
        return None
    if parts.scheme not in ("http", "https") or not host or "." not in host or parts.username or parts.password:
        return None
    return value


def _site(url: str) -> str:
    return urlsplit(url).hostname.lower().removeprefix("www.")


def _account_site(site: str):
    """The account platform this host belongs to, such as in.pinterest.com."""
    parts = site.split(".")
    return next((".".join(parts[i:]) for i in range(len(parts) - 1)
                 if ".".join(parts[i:]) in PROFILE_PATHS), None)


# Post addresses that carry the author's handle.
_AUTHOR_PATHS = {
    "x.com": re.compile(r"/([A-Za-z0-9_]{1,15})/status/\d+"),
    "twitter.com": re.compile(r"/([A-Za-z0-9_]{1,15})/status/\d+"),
    "tiktok.com": re.compile(r"/@([A-Za-z0-9_.]{2,24})/(?:video|photo)/\d+"),
    "threads.com": re.compile(r"/@([A-Za-z0-9_.]{1,30})/post/"),
    "threads.net": re.compile(r"/@([A-Za-z0-9_.]{1,30})/post/"),
    "instagram.com": re.compile(r"/([A-Za-z0-9_.]{1,30})/(?:p|reel)/"),
}


def _account(url: str, site: str):
    """(kind, handle) for one address. The handle is None when it names nobody."""
    path = urlsplit(url).path
    try:
        found = profile_handle(url)
    except ValueError:
        found = None
    if found:
        handle = found[1]
        # name.blogspot.com is the account; name.blogspot.com/2024/post is one post by it.
        if site.startswith(handle.lower() + ".") and path.strip("/"):
            return "social", handle
        if handle.endswith(".php"):  # facebook.com/story.php is a page, not a person
            return "profile" if handle == "profile.php" else "social", None
        return "profile", None if handle.isdigit() else handle
    platform = _account_site(site)
    author = _AUTHOR_PATHS.get(platform or "")
    hit = author.match(path) if author else None
    return "social" if platform else "web", hit[1] if hit else None


def _match(item):
    url = _web_url(item.get("link")) if isinstance(item, dict) else None
    if not url:
        return None
    site = _site(url)
    kind, handle = _account(url, site)
    thumbnail = _web_url(item.get("thumbnail"))
    if thumbnail and not (thumbnail.startswith("https://") and
                          (_site(thumbnail) == "serpapi.com" or _site(thumbnail).endswith(".gstatic.com"))):
        thumbnail = None
    return {
        "kind": kind,
        "title": _text(item.get("title"), 200) or site,
        "url": url, "site": site,
        "source": _text(item.get("source"), 80) or site,
        "date": _text(item.get("date"), 40) or None,
        "handle": handle,
        "thumbnail": thumbnail,
    }


def shape(items) -> dict:
    """Provider rows to our own small records, profiles first."""
    seen, groups = set(), {"profile": [], "social": [], "web": []}
    for item in items:
        row = _match(item)
        if row and row["url"] not in seen:
            seen.add(row["url"])
            groups[row["kind"]].append(row)
    return {"matches": [row for rows in groups.values() for row in rows[:MAX_PER_KIND]],
            "counts": {kind: len(rows) for kind, rows in groups.items()},
            "total": sum(map(len, groups.values()))}


def run(user, data: bytes) -> dict:
    """Check one photo for an account already known to be allowed."""
    kind = _checked_type(data)
    if searches_left() == 0:
        raise _used_up()
    tester = is_tester(user)
    mark = None if tester else _reserve(user["sub"])
    try:
        result = shape(_find_copies(data, kind))
    except Exception:
        if mark is not None:
            _refund(user["sub"], mark)
        raise
    finally:
        _forget_left()
    return result
