"""Bios, pictures and counts for the strongest matches of one username scan.

A Colab worker collects them while its scan is still running and sends them
with the finished scan. Render checks them, applies them, and fetches whatever
is missing itself, so a worker that sends nothing only costs time.
"""
import json
import math
import time
from concurrent.futures import ThreadPoolExecutor, wait
from urllib.parse import urlsplit

# Kept in step with PINNED in the Android app (UsernameSweep.kt).
PINNED = ("Instagram", "Pinterest", "YouTube")
LIMIT = 18  # cap the fan-out to keep latency predictable
# The profiles people most often come for. Should a worker's network get
# nothing from one of these, Render asks once from its own.
ASK_AGAIN = frozenset({"Instagram", "Pinterest", "TikTok", "GitHub", "Reddit"})
MAX_WIRE_BYTES = 48 * 1024  # the API refuses bodies over 64 KB

_TEXT = {"bio": 1000, "display_name": 200, "location": 200, "company": 200,
         "blog": 500, "created_at": 40}
_COUNTS = ("followers", "following", "posts", "karma", "repos")
_FLAGS = ("is_private", "is_verified")


def rank(result):
    """Pinned platforms first, then confirmed before probable, then by name."""
    platform = result.get("platform", "")
    pinned = PINNED.index(platform) if platform in PINNED else len(PINNED)
    return (pinned, 0 if result.get("confidence") == "high" else 1, platform.lower())


def wanted(result):
    return bool(result.get("exists") and not result.get("metadata_complete"))


def targets(found):
    """Ranked before the cap, so a slow answer never costs a pinned profile."""
    return sorted(filter(wanted, found), key=rank)[:LIMIT]


def _count(value):
    return type(value) in (int, float) and math.isfinite(value) and value >= 0


def _picture(value):
    if not isinstance(value, str) or len(value) > 2048:
        return False
    try:
        parts = urlsplit(value)
    except ValueError:
        return False
    return bool(parts.scheme in ("http", "https") and parts.hostname
                and parts.username is None and parts.password is None)


def clean(value):
    """{platform: {"fields", "picture"}} from untrusted input; bad parts dropped."""
    out = {}
    for entry in (value if isinstance(value, list) else [])[:LIMIT]:
        fields = entry.get("fields") if isinstance(entry, dict) else None
        name = entry.get("platform") if isinstance(entry, dict) else None
        if not isinstance(name, str) or not name or len(name) > 100 or not isinstance(fields, dict):
            continue
        good = {key: fields[key][:limit] for key, limit in _TEXT.items()
                if isinstance(fields.get(key), str) and fields[key]}
        good.update({key: fields[key] for key in _COUNTS if _count(fields.get(key)) and fields[key]})
        good.update({key: True for key in _FLAGS if fields.get(key) is True})
        if _picture(fields.get("profile_pic_url")):
            good["profile_pic_url"] = fields["profile_pic_url"]
        extra = fields.get("enriched_data")
        if isinstance(extra, dict):
            extra = {key[:40]: number for key, number in list(extra.items())[:10]
                     if isinstance(key, str) and _count(number)}
            if extra:
                good["enriched_data"] = extra
        out[name] = {"fields": good, "picture": entry.get("picture") is True}
    return out


class Collector:
    """Worker side: start on a match as soon as it is found."""

    def __init__(self, scope, enricher):
        # A Standard scan rarely finds more than the cap, so take every match.
        # Larger ones can only know their pinned profiles before the end.
        self._early = None if scope == "standard" else frozenset(PINNED)
        self._enricher = enricher
        self._pool = ThreadPoolExecutor(max_workers=8)
        self._started = {}

    def _fetch(self, row):
        before = dict(row)
        self._enricher.enrich(row)
        picture = bool(row.pop("profile_pic_data", None))
        return {"platform": before["platform"], "picture": picture,
                "fields": {key: value for key, value in row.items()
                           if value and before.get(key) != value and key not in ("platform", "username", "error")}}

    def _start(self, row):
        if row["platform"] not in self._started:
            self._started[row["platform"]] = self._pool.submit(self._fetch, dict(row))

    def offer(self, row):
        if (wanted(row) and len(self._started) < LIMIT * 2
                and (self._early is None or row["platform"] in self._early)):
            self._start(row)

    def finish(self, found, seconds=10):
        """Details for the strongest matches, or as many as arrive in time."""
        chosen = targets(found)
        until = time.monotonic() + seconds
        for row in chosen:
            self._start(row)
        futures = [self._started[row["platform"]] for row in chosen]
        wait(futures, timeout=max(0, until - time.monotonic()))
        out, size = [], 0
        for future in futures:
            if not future.done() or future.cancelled() or future.exception():
                continue
            [checked] = [{"platform": name, **details}
                         for name, details in clean([future.result()]).items()] or [None]
            if checked is None:
                continue
            size += len(json.dumps(checked)) + 2
            if size > MAX_WIRE_BYTES:
                break
            out.append(checked)
        return out

    def close(self):
        self._pool.shutdown(wait=False, cancel_futures=True)
