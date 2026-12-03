"""Find a Spotify account by its display name, through the indexed web.

Most Spotify usernames are random IDs (open.spotify.com/user/31zbuv...), so a
handle check at open.spotify.com/user/<handle> misses nearly everyone. Search
engines index profile and playlist pages under the display name instead:
"site:open.spotify.com 4ryanwalia" returns "4ryanwalia on Spotify" and
"... - playlist by 4ryanwalia". This service runs that one query, takes the
user IDs from profile results and from the owners of playlists credited to the
name, then opens each profile and keeps it only when Spotify's own page shows
that display name. A search snippet alone is never treated as a match.

Engines: Google Programmable Search when the existing GOOGLE_API_KEY and
GOOGLE_CX_ID are set, otherwise DuckDuckGo Lite. Bing's keyless RSS endpoint
ignores site: (measured 3 Dec 2026, it returned unrelated pages), so it is not
used. DuckDuckGo challenges some server addresses: a challenge is reported as
"unavailable" and pauses the engine; it is never solved or worked around.
"""
import html
import re
import threading
import time
from collections import OrderedDict
from urllib.parse import parse_qs, urlsplit

from bs4 import BeautifulSoup

from core import responses
from core.netguard import safe_get
from core.validation import ValidationError

UA = "MyRecon/1.0 (+https://myrecon.xyz)"
_HANDLE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{1,38}")
_SPOTIFY_PATH = re.compile(r"^/(?:intl-[a-z]{2}(?:-[a-z]{2})?/)?(user|playlist)/([A-Za-z0-9._-]{1,64})/?$", re.I)
_USER_LINK = re.compile(r"open\.spotify\.com/user/([A-Za-z0-9._-]{1,64})")
_OG = r"""<meta[^>]+property=["']og:%s["'][^>]+content=["']([^"']*)["']"""
MAX_PROFILES = 4
MAX_PLAYLISTS = 2
CACHE_SECONDS = 6 * 3600

_slots = threading.BoundedSemaphore(2)
_pace = threading.Lock()
_next_query = 0.0
_ddg_paused_until = 0.0
_cache = OrderedDict()
_cache_lock = threading.Lock()


class Unavailable(Exception):
    pass


def _norm(value):
    return re.sub(r"[\s._-]+", "", html.unescape(value or "")).casefold()


def _get(url, accept="text/html", params=None, limit=600_000, timeout=8):
    host = urlsplit(url).hostname
    with safe_get(url, params=params, allowed_hosts={host}, redirect_limit=2, stream=True,
                  headers={"User-Agent": UA, "Accept": accept, "Accept-Language": "en-US,en;q=0.9"},
                  timeout=(4, timeout)) as response:
        chunks, size = [], 0
        for chunk in response.iter_content(16384):
            chunks.append(chunk)
            size += len(chunk)
            if size >= limit:
                break
        return response.status_code, b"".join(chunks).decode("utf-8", errors="replace")


def _ddg(query):
    global _next_query, _ddg_paused_until
    with _pace:
        now = time.monotonic()
        if now < _ddg_paused_until:
            raise Unavailable()
        start = max(now, _next_query)
        _next_query = start + 1.5
    time.sleep(max(0, start - time.monotonic()))
    status, body = _get("https://lite.duckduckgo.com/lite/", params={"q": query})
    if status != 200 or "anomaly.js" in body or "challenge-form" in body:
        with _pace:
            _ddg_paused_until = time.monotonic() + 600
        raise Unavailable()
    soup = BeautifulSoup(body, "html.parser")
    links = soup.select("a.result-link")
    if not links and "No results" not in body and "no-results" not in body:
        raise Unavailable()
    rows = []
    for anchor in links:
        href = anchor.get("href", "")
        href = parse_qs(urlsplit(href).query).get("uddg", [href])[0]
        rows.append({"url": href, "title": " ".join(anchor.get_text().split())})
    return rows


def _google(query):
    from modules.google_dork import GoogleDorkEngine
    engine = GoogleDorkEngine(delay=0.35)
    if not (engine.api_key and engine.cx_id):
        return None
    rows = engine._execute_query(query, time.monotonic() + 12)
    if any("code" in row for row in rows):
        return None
    return [{"url": row["url"], "title": row["title"]} for row in rows]


def search(query):
    rows = _google(query)
    return rows if rows is not None else _ddg(query)


def candidates(handle, rows):
    """User IDs worth opening: profile results, then owners of credited playlists."""
    users, playlists = [], []
    want = _norm(handle)
    for row in rows:
        parts = urlsplit(row.get("url", ""))
        if parts.hostname != "open.spotify.com":
            continue
        m = _SPOTIFY_PATH.match(parts.path)
        if not m:
            continue
        kind, ident = m.group(1).lower(), m.group(2)
        title = row.get("title", "")
        if kind == "user" and ident not in users:
            users.append(ident)
        elif kind == "playlist" and ident not in playlists:
            credited = re.search(r"playlist by (.+?)\s*(?:\|\s*Spotify)?$", title, re.I)
            if credited and _norm(credited.group(1)) == want:
                playlists.append(ident)
    return users[:MAX_PROFILES], playlists[:MAX_PLAYLISTS]


def profile(ident):
    """Spotify's own server-rendered profile page: (display name, image) or None."""
    status, body = _get("https://open.spotify.com/user/" + ident, limit=300_000)
    if status != 200:
        return None
    name = re.search(_OG % "title", body)
    image = re.search(_OG % "image", body)
    if not name or not name.group(1).strip():
        return None
    return html.unescape(name.group(1)).strip(), (image.group(1) if image else None)


def lookup(handle):
    key = handle.casefold()
    with _cache_lock:
        cached = _cache.get(key)
        if cached and cached[0] > time.monotonic():
            return cached[1]
    rows = search(f"site:open.spotify.com {handle}")
    users, playlists = candidates(handle, rows)
    for ident in playlists:
        try:
            status, body = _get("https://open.spotify.com/playlist/" + ident, limit=450_000)
        except Exception:  # noqa: BLE001 - one playlist never fails the lookup
            continue
        if status == 200:
            owner = _USER_LINK.search(body)
            if owner and owner.group(1) not in users:
                users.append(owner.group(1))
    want = _norm(handle)
    found = []
    for ident in users[:MAX_PROFILES + MAX_PLAYLISTS]:
        try:
            page = profile(ident)
        except Exception:  # noqa: BLE001
            continue
        # Spotify's own page must show the name; IDs that equal the handle count too.
        if page and (_norm(page[0]) == want or ident.casefold() == key):
            found.append({"url": "https://open.spotify.com/user/" + ident, "user_id": ident,
                          "display_name": page[0], "image": page[1]})
    result = {"status": "found" if found else "none", "profiles": found}
    with _cache_lock:
        _cache[key] = (time.monotonic() + CACHE_SECONDS, result)
        _cache.move_to_end(key)
        while len(_cache) > 500:
            _cache.popitem(last=False)
    return result


def register(app, json_body):
    @app.post("/api/spotify-lookup")
    def spotify_lookup():
        data = json_body()
        handle = data.get("handle") if isinstance(data, dict) else None
        if not isinstance(handle, str) or not _HANDLE.fullmatch(handle):
            raise ValidationError("Enter a valid name or handle of up to 39 characters.")
        if not _slots.acquire(blocking=False):
            response, status = responses.error("The Spotify search is busy.", 503, "busy")
            response.headers["Retry-After"] = "5"
            return response, status
        try:
            payload = lookup(handle)
        except Exception:  # noqa: BLE001 - engine refused or unreachable
            payload = {"status": "unavailable", "profiles": []}
        finally:
            _slots.release()
        response, status = responses.ok({"handle": handle, **payload})
        response.headers["Cache-Control"] = "no-store"
        return response, status
