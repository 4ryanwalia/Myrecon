"""
Username / full-name search service.

Pipeline:
  1. Username enumeration across the platform database (verified matches only)
  2. Parallel profile enrichment (bio, followers, avatar) for the matches
  3. Optional Google dorking when a Custom Search key is configured, with
     every profile-shaped hit re-fetched and verified before it counts as a
     profile, search indexes lag reality, and a result the user clicks into
     a "no such account" page is worse than no result at all
  4. Identity correlation into clusters

Two entry points share the same pipeline:
  * search_username(...)  -> runs it and returns the final dict (cached path)
  * stream_username(...)  -> a generator yielding progress events then the
    final result, for the live progress UI.
"""

import os
from datetime import datetime, timezone
import queue
import threading
from concurrent.futures import ThreadPoolExecutor
import config

from modules.username_checker import (
    UsernameChecker, extract_metadata, platform_category, verify_profile_url,
)
from modules.google_dork import GoogleDorkEngine
from modules.correlator import IdentityCorrelator
from modules import profile_details
from modules.enrichment import ProfileEnricher
from modules.code_exposure import github_commit_emails
from data.profile_urls import profile_handle
from utils.parser import categorise_result
from modules.user_scanner import scan_selected

_VERIFY_LIMIT = 24  # cap dork-hit verification fan-out for the same reason


def _has_google() -> bool:
    return bool(os.environ.get("GOOGLE_API_KEY") and os.environ.get("GOOGLE_CX_ID"))


def _strip_binary(results: list[dict]) -> None:
    for r in results:
        r.pop("profile_pic_data", None)


def _dress_for_card(result: dict) -> None:
    """
    What a result card shows beyond the finding: a picture that really is the
    account's, and the category its colour comes from.

    A platform's share banner or stock silhouette next to "Account found"
    would read as the person's own photo. The full sweep already refuses
    those; the page-tag reader and the enrichers did not.
    """
    from modules.sweep import clean_avatar
    picture = clean_avatar(result.get("profile_pic_url"))
    if picture:
        result["profile_pic_url"] = picture
    else:
        result.pop("profile_pic_url", None)
    category = result.get("platform_category") or platform_category(result.get("platform"))
    if category:
        result["platform_category"] = category


def _noop(_event: dict) -> None:
    pass


def _apply_details(result, got) -> bool:
    """Use a worker's answer for one profile. False means fetch it here."""
    if got is None:
        return False
    if (result["platform"] in profile_details.ASK_AGAIN and not got["fields"]
            and not result.get("bio") and not result.get("profile_pic_url")):
        return False
    ProfileEnricher.fill_username(result)
    result.update(got["fields"])
    if got["picture"] and result.get("profile_pic_url"):
        # The correlator only asks whether a picture loaded. Stripped with the
        # rest before anything is returned.
        result["profile_pic_data"] = b"1"
    return True


def _enrich_profiles(found: list[dict], emit=_noop, details=None) -> None:
    """
    Enrich the strongest matches in parallel, emitting progress.

    Ranked before the cap is applied, not after. The list arrives in
    thread-completion order, so slicing it raw meant the avatar and bio a user
    actually came for could be dropped on a busy scan purely because Instagram
    answered nineteenth.

    `details` holds what a Colab worker already fetched. Only the rest is
    fetched here.
    """
    targets = profile_details.targets(found)
    if details:
        targets = [r for r in targets if not _apply_details(r, details.get(r["platform"]))]
    if not targets:
        return
    enricher = ProfileEnricher(delay=0)
    total = len(targets)
    done = 0
    lock = threading.Lock()

    def _run(result):
        nonlocal done
        had_error = "error" in result
        try:
            enricher.enrich(result)
            if not had_error:
                result.pop("error", None)
        except Exception:
            pass
        with lock:
            done += 1
            emit({
                "type": "progress", "phase": "Enriching profiles",
                "percent": 70 + int((done / total) * 25),
                "detail": f"Fetching avatars & bios ({done}/{total})",
            })

    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(_run, targets))


def _verify_dork_profiles(results: list[dict], target: str, emit=_noop) -> None:
    """
    Re-fetch every profile-shaped dork hit and demote the ones that aren't real.

    A Custom Search hit only proves Google indexed that URL at some point.
    Profiles get deleted, renamed and suspended, and the shape check upstream
    cannot see any of that, so the survivors are fetched and scored with the
    same signals the platform sweep uses. Whatever fails becomes a mention: it
    stays visible as a lead, it just stops claiming to be an account.

    Anything past `_VERIFY_LIMIT` is demoted unchecked, because unverified and
    confirmed must not end up in the same bucket.
    """
    candidates = [r for r in results if r.get("category") == "profile"]
    if not candidates:
        return

    for r in candidates[_VERIFY_LIMIT:]:
        r["category"] = "mention"
    candidates = candidates[:_VERIFY_LIMIT]

    total = len(candidates)
    done = 0
    lock = threading.Lock()

    def _check(result: dict) -> None:
        nonlocal done
        url = result.get("url", "")
        try:
            verdict = verify_profile_url(url, target)
        except Exception:  # noqa: BLE001 - a failed check is a failed match
            verdict = {"ok": False, "status_code": -3, "meta": {}}

        if verdict["ok"]:
            result["exists"] = True
            result["verified"] = True
            result["confidence"] = verdict["confidence"]
            result["match_score"] = verdict["match_score"]
            result["status_code"] = verdict["status_code"]
            match = profile_handle(url)
            if match and not result.get("platform"):
                result["platform"] = match[0]
            extract_metadata(result, verdict["meta"])
        else:
            result["category"] = "mention"
            result["exists"] = False
            result["status_code"] = verdict["status_code"]

        with lock:
            done += 1
            emit({
                "type": "progress", "phase": "Searching the web",
                "percent": 95, "detail": f"Verifying web hits ({done}/{total})",
            })

    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(_check, candidates))
    for r in candidates:
        _dress_for_card(r)


def _rejections(checker: UsernameChecker) -> list[dict]:
    """
    The platforms that were checked and deliberately not reported.

    Worth returning rather than discarding: "112 checked, none of them yours,
    here is what each one answered" is a stronger statement than silence, and
    it is the only way a user can tell a thorough scan from a lazy one. It is
    also the check on our own scoring, if a platform the user knows they are
    on shows up here, the reason says exactly which signal was missing.
    """
    out = []
    for r in getattr(checker, "all_results", []):
        if r.get("exists"):
            continue
        out.append({
            "platform": r.get("platform", ""),
            "url": r.get("url", ""),
            "status_code": r.get("status_code", 0),
            "reason": r.get("reason", ""),
        })
    out.sort(key=lambda r: r["platform"].lower())
    return out


def _standard_platform_checks(checker: UsernameChecker) -> list[dict]:
    """Return one honest, compact outcome for every standard-scan request.

    The existing ``rejected`` list is deliberately only the non-matches.  It
    answers why a profile was omitted, but it cannot answer the more basic
    question a report reader has: *which platforms did this scan actually
    visit?*  Keep that record separate from findings and do not turn a timeout,
    a block, or weak evidence into a "no account" claim.
    """
    checks = []
    for result in getattr(checker, "all_results", []):
        status_code = result.get("status_code", 0)
        score = result.get("match_score")
        if result.get("exists"):
            verdict = "possible" if result.get("confidence") == "low" else "found"
            reason = ("only weak profile signals" if verdict == "possible"
                      else "profile signals matched")
        elif (status_code in (404, 410)
              or (isinstance(score, (int, float)) and score <= -10)):
            verdict = "not_found"
            reason = result.get("reason") or "the platform reported no such account"
        else:
            verdict = "unknown"
            reason = result.get("reason") or "the platform could not verify this handle"
        checks.append({
            "platform": result.get("platform", ""),
            "url": result.get("url", ""),
            "verdict": verdict,
            "status_code": status_code,
            "reason": reason,
        })
    return sorted(checks, key=lambda r: r["platform"].lower())


def _full_platform_checks(hits: list[dict]) -> list[dict]:
    """Project every full-sweep verdict into the report's platform-check log."""
    checks = []
    for hit in hits:
        checks.append({
            "platform": hit.get("platform", ""),
            "category": hit.get("platform_category", ""),
            "url": hit.get("url", ""),
            "verdict": hit.get("verdict", "unknown"),
            "status_code": hit.get("status_code", 0),
            "reason": hit.get("reason", ""),
            "unreachable": bool(hit.get("unreachable")),
        })
    return sorted(checks, key=lambda r: r["platform"].lower())


def _code_exposure(profiles: list[dict], username: str, emit=_noop, code_check=None) -> list[dict]:
    """
    Findings about what the handle leaks, as opposed to where it exists.

    Only runs when GitHub was actually confirmed, it costs six API calls
    against a 60/hour unauthenticated budget, and spending those on a handle
    with no GitHub account would burn the allowance for six real scans.
    """
    on_github = any(
        r.get("exists") and "github.com/" in r.get("url", "").lower()
        and "gist." not in r.get("url", "").lower()
        for r in profiles
    )
    if not on_github:
        return []

    emit({"type": "progress", "phase": "Checking exposure", "percent": 96,
          "detail": "Reading public commit metadata…"})
    try:
        # Started during the scan when a Colab worker ran it.
        found = code_check() if code_check else github_commit_emails(username)
    except Exception:  # noqa: BLE001 - an exposure check must not fail a scan
        return []

    if not (found.get("emails") or found.get("protected") or found.get("error")):
        return []
    return [{"type": "commit_email", "source": "github", **found}]


# Platforms surfaced first when they are found at all, the account a person
# actually came to look up, per category: Instagram and Pinterest for social,
# YouTube for video. The web UI shows every profile, but the Android app shows
# only the first account per category until the reward gate is unlocked, so the
# head of this list is the entire result for most people.
#
# The list itself is modules/profile_details.PINNED, kept in step with PINNED in
# app/.../data/UsernameSweep.kt.
_PINNED_PLATFORMS = profile_details.PINNED
_profile_rank = profile_details.rank


def _bucket(results: list[dict]) -> tuple:
    """
    Split results into (profiles, documents, mentions).

    A profile must be confirmed, categorised as one *and* carrying `exists`.
    Anything shaped like a profile that was never confirmed is reported as a
    mention rather than quietly discarded, so the finding survives without
    overstating what is known about it.
    """
    profiles, documents, mentions = [], [], []
    for r in results:
        category = r.get("category")
        if category == "document":
            documents.append(r)
        elif category == "profile" and r.get("exists"):
            profiles.append(r)
        elif category == "profile":
            r["category"] = "mention"
            mentions.append(r)
        else:
            mentions.append(r)

    profiles.sort(key=_profile_rank)
    return profiles, documents, mentions


# Only what a live card shows. Status codes, match scores and anything
# binary stay out of the stream.
_LIVE_FIELDS = ("platform", "platform_category", "url", "username", "confidence", "display_name",
                "bio", "profile_pic_url", "followers", "following", "public_links", "statistics", "metadata_source")


def _live_view(result: dict, username: str) -> dict:
    view = {k: result[k] for k in _LIVE_FIELDS if result.get(k)}
    _dress_for_card(view)
    view["category"] = categorise_result(dict(result), username)
    return view


def _run_username(username: str, deep: bool, emit=_noop, platform_results=None, details=None,
                  code_check=None) -> dict:
    """Core username pipeline. `emit(event)` receives progress events."""
    all_results: list[dict] = []
    errors: list[dict] = []

    # ── Phase 1: verified username enumeration ───────────────────
    emit({"type": "progress", "phase": "Checking platforms", "percent": 2,
          "detail": "Starting scan…"})

    def _checker_cb(module, message, progress, results):
        emit({
            "type": "progress", "phase": "Checking platforms",
            "percent": max(2, int(progress * 0.68)), "detail": message,
        })
        # Each hit goes out the moment its platform answers, so the page can
        # draw the card during the sweep instead of after enrichment. The
        # final "complete" event still carries the full, enriched result and
        # replaces these; this is a preview, not a second source of truth.
        for r in results or []:
            emit({"type": "found", "result": _live_view(r, username)})

    rejected: list[dict] = []
    platform_checks: list[dict] = []
    try:
        checker = UsernameChecker(max_workers=8, delay=0)
        if platform_results is None:
            found = checker.scan(username, callback=_checker_cb, deep=deep)
        else:
            checker.all_results = platform_results
            found = [r for r in platform_results if r.get("exists")]
        for r in found:
            r["category"] = categorise_result(r, username)
        all_results.extend(found)
        rejected = _rejections(checker)
        platform_checks = _standard_platform_checks(checker)
        if any(r.get("reason") == "not checked before the scan deadline" for r in platform_results or []):
            errors.append({"source": "username_check", "code": "out_of_time", "retryable": True,
                           "message": "Some platforms were not checked before the scan deadline."})
    except Exception:  # noqa: BLE001 - preserve any already verified hits
        if 'checker' in locals():
            all_results.extend(r for r in getattr(checker, "all_results", []) if r.get("exists"))
        errors.append({"source": "username_check", "code": "unavailable", "retryable": True,
                       "message": "Some platform checks could not complete. Displaying completed results."})

    # ── Phase 2: enrichment (avatars, bios, follower counts) ─────
    emit({"type": "progress", "phase": "Enriching profiles", "percent": 70,
          "detail": "Fetching profile details…"})
    _enrich_profiles(all_results, emit, details)
    for r in all_results:
        _dress_for_card(r)

    # ── Phase 3: Google dorking (optional) ───────────────────────
    if _has_google():
        emit({"type": "progress", "phase": "Searching the web", "percent": 95,
              "detail": "Google dorking…"})
        try:
            dork = GoogleDorkEngine(delay=0.2)
            dork_results = dork.scan_username(username, deep=deep)
            errors.extend(getattr(dork, "errors", []))
            for r in dork_results:
                r["category"] = categorise_result(r, username)
            _verify_dork_profiles(dork_results, username, emit)
            all_results.extend(dork_results)
        except Exception:
            errors.append({"source": "google_dork", "code": "unavailable", "retryable": True,
                           "message": "Google web search is currently unreachable. Displaying other results."})

    # ── Phase 4: what the handle leaks, not just where it exists ─
    exposures = _code_exposure(all_results, username, emit, code_check)

    # ── Phase 5: identity correlation ────────────────────────────
    emit({"type": "progress", "phase": "Correlating identities", "percent": 97,
          "detail": "Linking profiles across platforms…"})
    clusters = []
    try:
        clusters = IdentityCorrelator().correlate(all_results, target_username=username)
        for c in clusters:
            c.pop("profile_pic_data", None)
    except Exception:
        pass

    _strip_binary(all_results)

    profiles, documents, mentions = _bucket(all_results)

    return {
        "status": "ok",
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "partial": bool(errors),
        "errors": errors,
        "query": {"username": username, "deep": deep, "scope": "standard"},
        "user_scanner": scan_selected(username, "username", permitted=False),
        "summary": {
            "total": len(profiles) + len(documents) + len(mentions),
            "profiles": len(profiles),
            "documents": len(documents),
            "mentions": len(mentions),
            "clusters": len(clusters),
            "checked": len(platform_checks),
            "rejected": len(rejected),
            "exposures": len(exposures),
        },
        "results": {"profiles": profiles, "documents": documents, "mentions": mentions},
        "identity_clusters": clusters,
        "exposures": exposures,
        "rejected": rejected,
        "platform_checks": platform_checks,
    }


def _run_full(username: str, emit=_noop, extended: bool = False, sweep_results=None, stop_event=None,
              details=None, code_check=None) -> dict:
    """
    The Android app's platform sweep (561 on the web), run here for signed-in accounts.
    Guests use the separate Quick pipeline; this builds the complete Standard report.

    Same envelope as _run_username so the page renders it with the same code,
    plus two things only this engine can say: `coverage` (how much of the map
    was legible, blocked platforms included) and `unverified` (platforms that
    answered but cannot distinguish a real account from a placeholder, shown
    as links to check by hand, never as found).
    """
    from modules.sweep import Sweep, FOUND, NOT_FOUND, EXTENDED

    emit({"type": "progress", "phase": "Checking platforms", "percent": 2,
          "detail": "Starting extended scan…" if extended else "Starting full scan…"})

    def on_result(hit, checked, total):
        emit({
            "type": "progress", "phase": "Checking platforms",
            "percent": max(2, int(checked / total * 68)),
            "detail": f"[{checked}/{total}] {hit['platform']}, "
                      f"{hit['verdict'].replace('_', ' ')}",
        })
        if hit["exists"]:
            emit({"type": "found", "result": _live_view(hit, username)})

    if sweep_results is not None:
        hits, coverage = sweep_results
    else:
        sweep = Sweep(username, concurrency=config.SWEEP_CONCURRENCY,
                      deadline_seconds=(config.EXTENDED_SCAN_DEADLINE_SECONDS if extended
                                        else config.FULL_SCAN_DEADLINE_SECONDS),
                      stop_event=stop_event)
        hits, coverage = sweep.run(on_result=on_result, platforms=EXTENDED if extended else None)
        if stop_event is not None and stop_event.is_set():
            raise RuntimeError("Scan cancelled")
    platform_checks = _full_platform_checks(hits)

    found = [h for h in hits if h["verdict"] == FOUND]
    for r in found:
        r["category"] = categorise_result(r, username)
    unverified = sorted(
        ({"platform": h["platform"], "url": h["url"], "reason": h["reason"]}
         for h in hits if h["verdict"] not in (FOUND, NOT_FOUND)),
        key=lambda r: r["platform"].lower(),
    )
    rejected = sorted(
        ({"platform": h["platform"], "url": h["url"], "status_code": h["status_code"],
          "reason": h["reason"]}
         for h in hits if h["verdict"] == NOT_FOUND),
        key=lambda r: r["platform"].lower(),
    )

    emit({"type": "progress", "phase": "Enriching profiles", "percent": 70,
          "detail": "Fetching profile details…"})
    _enrich_profiles(found, emit, details)
    for r in found:
        _dress_for_card(r)
    exposures = _code_exposure(found, username, emit, code_check)

    emit({"type": "progress", "phase": "Correlating identities", "percent": 97,
          "detail": "Linking profiles across platforms…"})
    clusters = []
    try:
        clusters = IdentityCorrelator().correlate(found, target_username=username)
        for c in clusters:
            c.pop("profile_pic_data", None)
    except Exception:
        pass
    _strip_binary(found)
    profiles, documents, mentions = _bucket(found)

    return {
        "status": "ok",
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "query": {"username": username, "deep": True,
                  "scope": "extended" if extended else "full"},
        "partial": bool(coverage.get("unchecked")),
        "errors": ([{"source": "username_sweep", "code": "timeout", "retryable": True,
                     "message": "The scan reached its time budget. Unchecked platforms remain unknown."}]
                   if coverage.get("unchecked") else []),
        "summary": {
            "total": len(profiles) + len(documents) + len(mentions),
            "profiles": len(profiles),
            "documents": len(documents),
            "mentions": len(mentions),
            "clusters": len(clusters),
            "checked": len(platform_checks),
            "rejected": len(rejected),
            "unverified": len(unverified),
            "exposures": len(exposures),
        },
        "coverage": coverage,
        "user_scanner": scan_selected(username, "username", permitted=False),
        "results": {"profiles": profiles, "documents": documents, "mentions": mentions},
        "identity_clusters": clusters,
        "exposures": exposures,
        "rejected": rejected,
        "unverified": unverified,
        "platform_checks": platform_checks,
    }


def search_username(username: str, deep: bool = False) -> dict:
    """Non-streaming entry point (used by the cached JSON endpoint)."""
    return _run_username(username, deep, _noop)


def stream_username(username: str, deep: bool = False, scope: str = "standard"):
    """
    Generator yielding progress event dicts, ending with either
    {"type": "complete", "data": <result>} or {"type": "error", ...}.

    The pipeline runs on a worker thread and pushes events through a queue
    so they can be streamed to the client as they happen.
    """
    q: "queue.Queue" = queue.Queue(maxsize=64)
    stop = threading.Event()
    holder: dict = {}

    def emit(event: dict) -> None:
        while not stop.is_set():
            try:
                q.put(event, timeout=0.2)
                return
            except queue.Full:
                continue

    def worker():
        try:
            if scope in ("full", "extended"):
                holder["data"] = _run_full(username, emit, extended=scope == "extended", stop_event=stop)
            else:
                holder["data"] = _run_username(username, deep, emit)
        except Exception:  # noqa: BLE001
            holder["error"] = "The scan could not complete. Please try again."
        finally:
            emit(None)  # sentinel

    thread = threading.Thread(target=worker, daemon=True)
    thread.start()
    try:
        while True:
            try:
                event = q.get(timeout=5)
            except queue.Empty:
                yield {"type": "heartbeat"}
                continue
            if event is None:
                break
            yield event
    finally:
        stop.set()
        # The API must retain the resource slot until active probes finish.
        # emit() stops writing immediately, even if the client left mid-scan.
        thread.join()

    if "error" in holder:
        yield {"type": "error", "error": holder["error"]}
    else:
        yield {"type": "complete", "data": holder["data"]}


def search_fullname(full_name: str, deep: bool = False) -> dict:
    all_results: list[dict] = []
    errors = []

    if not _has_google():
        return {
            "status": "ok",
            "query": {"full_name": full_name, "deep": deep},
            "summary": {"total": 0, "profiles": 0, "documents": 0, "mentions": 0},
            "results": {"profiles": [], "documents": [], "mentions": []},
            "notice": "Full-name search requires a Google Custom Search key on the server.",
        }

    try:
        dork = GoogleDorkEngine(delay=0.2)
        dork_results = dork.scan_username(full_name, deep=deep)
        errors.extend(getattr(dork, "errors", []))
        # No handle to match a full name against, so the URL shape is all the
        # cheap filtering there is; the HTTP verification below is what decides
        # whether a hit is a live profile.
        for r in dork_results:
            r["category"] = categorise_result(r)
        _verify_dork_profiles(dork_results, full_name)
        all_results.extend(dork_results)
    except Exception:  # noqa: BLE001
        errors.append({"source": "google_dork", "code": "unavailable", "retryable": True,
                       "message": "Google web search is currently unreachable. Displaying completed results."})

    _strip_binary(all_results)
    profiles, documents, mentions = _bucket(all_results)

    return {
        "status": "ok",
        "query": {"full_name": full_name, "deep": deep},
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "partial": bool(errors),
        "errors": errors,
        "summary": {
            "total": len(all_results),
            "profiles": len(profiles),
            "documents": len(documents),
            "mentions": len(mentions),
        },
        "results": {"profiles": profiles, "documents": documents, "mentions": mentions},
    }
