"""
Email intelligence, reliable sources only.

The previous version fanned out to ~50 undocumented private "email exists"
endpoints (Spotify, Adobe, Discord, banks, ...). Those break constantly and
produce false positives, so they have been removed in favour of a small set
of sources that are documented, stable, and accurate:

  • Format & provider analysis   (local, deterministic)
  • MX validation via DNS-over-HTTPS
  • Gravatar profile + avatar     (public, documented)
  • LeakCheck public breach API   (free, documented)
  • XposedOrNot breach analytics  (free, documented, per-breach detail)
  • Have I Been Pwned             (official API, when a key is configured)
  • GitHub commit-email search    (official API)
  • keys.openpgp.org              (lists an address only once its owner
                                   has confirmed it by email)

"Linked services" is built only from those: named breaches the address
appears in, public profiles, and optional bounded registration signals.
Password-recovery requests are excluded; see registered_accounts.
"""

import hashlib
import os
import re
from typing import Optional

import requests

from modules.network import _doh_query
from modules.sensitive_breaches import POLICY_NOTE, drop_sensitive, is_sensitive

_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)
_HEADERS = {"User-Agent": _UA}


def _source_status(source: dict) -> str:
    state = source.get("status") or ("ok" if source else "unknown")
    if state not in ("skipped", "unconfigured", "rate_limited") and (source.get("error") or source.get("checked") is False):
        return "unavailable"
    return state


def _worst_status(breaches: dict, fallback: Optional[dict], darkweb: dict) -> str:
    """One word for how much the breach answer can be trusted.

    Ordered by how misleading a clean-looking result would be. If ANY source
    was rate-limited or down, the absence of findings is not evidence of
    safety, and the client is told so rather than left to infer it from an
    empty list.

    "partial" is the case worth naming: one source answered and another did
    not, so there are real findings on screen AND a gap behind them.
    """
    states = [_source_status(breaches)]
    if fallback:
        states.append(_source_status(fallback))
    if darkweb:
        states.append(_source_status(darkweb))

    answered = [x for x in states if x == "ok"]
    broken = [x for x in states if x not in ("ok", "skipped", "unconfigured")]

    if not broken and answered:
        return "ok"
    if "rate_limited" in broken:
        return "partial_rate_limited" if answered else "rate_limited"
    return "partial_unavailable" if answered else "unavailable"


def _retry_after(resp) -> Optional[int]:
    """Seconds the server asked us to wait, when it says.

    Both breach sources can answer 429, and neither documents a retry-after
    header, so this is usually None. Reading the header when it is there rather
    than guessing is the difference between telling someone "try again in 2
    seconds" and inventing a cooldown they then wait out for no reason.
    """
    raw = resp.headers.get("retry-after") or resp.headers.get("Retry-After")
    try:
        return max(0, int(str(raw).strip()))
    except (TypeError, ValueError):
        return None
_TIMEOUT = 10
# Breach analytics returns a large document (150 KB+ for heavily exposed
# addresses), so it gets a longer budget than the other lookups.
_ANALYTICS_TIMEOUT = 20
# Per-breach records sent to the client, most records-leaked first. The full
# count is still reported; this only bounds the response payload.
_MAX_BREACH_DETAILS = 30


def _first(value):
    """XposedOrNot returns some metrics as a bare object and others wrapped in
    a single-element list, depending on the field. Normalise both to an object."""
    if isinstance(value, list):
        return value[0] if value else {}
    return value or {}


def _int(value) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return 0


def _clip(text: str, limit: int) -> str:
    text = " ".join(str(text or "").split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _flatten_categories(tree: dict) -> list:
    """
    Flatten XposedOrNot's nested xposed_data tree into a ranked list of the
    data types that actually leaked:

        {"children": [{"name": "🔒 Security Practices",
                       "children": [{"name": "data_Passwords", "value": 142}]}]}
        → [{"name": "Passwords", "category": "Security Practices", "count": 142}]
    """
    out = []
    for group in (tree or {}).get("children") or []:
        # Category labels ship with a leading emoji; keep the words only.
        raw = str(group.get("name", ""))
        category = "".join(c for c in raw if c.isalnum() or c in " &-/").strip()
        for leaf in group.get("children") or []:
            name = str(leaf.get("name", ""))
            out.append({
                "name": name[5:] if name.startswith("data_") else name,
                "category": category,
                "count": _int(leaf.get("value")),
            })
    return sorted(out, key=lambda x: x["count"], reverse=True)


# Breach names that are compilations, not a company's own user table: combo
# lists, stealer logs, paste scrapes, spam-bot and verification dumps. Being in
# one says nothing about which sites the address was registered on, so they
# are counted but never listed as a linked service.
_COMPILATION = re.compile(
    r"collection|combo|compil|stealer|\blogs?$|anti.?public|exploit\.?in|pemiblanc|"
    r"spambot|river.?city|verifications?\.?io|paste|unknown|^private|cit0day|"
    r"naz\.?api|synthient|telegram|breach.?(db|base)|leak.?(db|base)|aggregat",
    re.I,
)


def _service_key(name: str) -> str:
    """"LinkedIn" and "linkedin.com" -> one key."""
    key = str(name or "").strip().lower()
    key = re.sub(r"\.(com|net|org|io|co|me|ru|de|fr|uk|in)$", "", key)
    return re.sub(r"[^a-z0-9]", "", key)


def _service_match_keys(name: str = "", domain: str = "", service_id: str = "") -> list[str]:
    """Candidate keys for matching a service across names, IDs, subdomains, and alt TLDs."""
    keys: list[str] = []

    def add_key(value: str) -> None:
        if value and value not in keys:
            keys.append(value)

    def add_domain_keys(raw: str) -> None:
        host = str(raw or "").strip().lower().rstrip(".")
        if not re.fullmatch(r"[a-z0-9-]+(?:\.[a-z0-9-]+)+", host):
            return
        labels = host.split(".")
        if (
            len(labels) >= 3
            and len(labels[-1]) == 2
            and labels[-2] in {"co", "com", "org", "net", "edu", "gov", "ac", "ne", "or"}
        ):
            stem = labels[:-2]
        elif len(labels) >= 2 and re.fullmatch(r"[a-z]{2,12}", labels[-1]):
            stem = labels[:-1]
        else:
            stem = labels
        if stem:
            add_key(re.sub(r"[^a-z0-9]", "", "".join(stem)))
            registrable = re.sub(r"[^a-z0-9]", "", stem[-1])
            if len(stem) == 1 or len(registrable) >= 2:
                add_key(registrable)
        add_key(re.sub(r"[^a-z0-9]", "", host))

    for raw in (name, service_id):
        add_key(_service_key(raw))
        add_domain_keys(raw)
    add_key(_service_key(domain))
    add_domain_keys(domain)
    return keys


def _domain_of(name: str) -> str:
    name = str(name or "").strip().lower()
    return name if re.fullmatch(r"[a-z0-9-]+(\.[a-z0-9-]+)+", name) else ""


def _linked_services(gravatar: dict, github, pgp: dict, breaches: dict,
                     darkweb: dict, fallback: dict) -> dict:
    """
    Every service this address is tied to by evidence, one row each.

    Two kinds of evidence, and the row says which:
      breach   the address is in that company's own leaked user data, so it
               was registered there at the time (it may have been closed since)
      profile  a public source answered for this exact address right now

    Historical records are evidence of a past service association, not proof
    of an active account. Optional registration signals are merged separately.
    A missing service means no evidence, never no account.
    """
    rows: dict = {}
    compilations = set()

    def add(name, kind, evidence, url="", domain="", date=""):
        key = _service_key(name)
        if not key:
            return
        row = rows.get(key)
        if row is None:
            rows[key] = {"service": str(name).strip(), "kind": kind, "evidence": evidence,
                         "url": url, "domain": domain, "date": date}
            return
        # Keep the strongest piece of evidence; fill blanks from the others.
        if row["kind"] == "breach" and kind == "profile":
            row.update(kind=kind, evidence=evidence, url=url or row["url"])
        row["url"] = row["url"] or url
        row["domain"] = row["domain"] or domain
        row["date"] = row["date"] or date

    if gravatar.get("exists"):
        add("Gravatar", "profile", "Public Gravatar profile for this address",
            gravatar.get("profile_url") or "https://gravatar.com", "gravatar.com")
        for acc in gravatar.get("accounts") or []:
            if acc.get("name"):
                add(acc["name"], "profile", "Listed on this address's Gravatar profile",
                    acc.get("url", ""))
                row = rows.get(_service_key(acc["name"]))
                if row:
                    row["basis"] = "owner_declared"
    if github and github.get("username", github.get("url")):
        add("GitHub", "profile", github.get("evidence") or "Public GitHub evidence for this email",
            github.get("url", ""), "github.com")
        rows[_service_key("GitHub")]["basis"] = "historical_commit" if github.get("evidence_url") else "exact_public_email"
    if (pgp or {}).get("exists"):
        add("OpenPGP key", "profile", "Published key; the owner confirmed this address",
            "https://keys.openpgp.org", "keys.openpgp.org")

    def add_breach(name, domain="", date=""):
        if not name:
            return
        if _COMPILATION.search(str(name)):
            compilations.add(_service_key(name))
            return
        domain = domain or _domain_of(name)
        year = str(date or "")[:4]
        year = year if year.isdigit() else ""
        add(name, "breach", "In this company's leaked user data",
            f"https://{domain}" if domain else "", domain, year)

    for b in darkweb.get("breaches") or []:
        add_breach(b.get("name"), b.get("domain", ""), b.get("date", ""))
    for src in (breaches, fallback or {}):
        for b in src.get("sources") or []:
            add_breach(b.get("name"), "", b.get("date", ""))

    ordered = sorted(rows.values(),
                     key=lambda r: (r["kind"] != "profile", r["service"].lower()))
    return {
        "services": ordered,
        "count": len(ordered),
        "from_breaches": sum(r["kind"] == "breach" for r in ordered),
        "from_profiles": sum(r["kind"] == "profile" for r in ordered),
        "compilations_skipped": len(compilations),
    }


def _merge_registration_services(services: dict, registration: dict) -> dict:
    rows: dict = {}
    key_to_primary: dict[str, str] = {}
    for r in services["services"]:
        primary = _service_key(r["service"])
        if not primary:
            continue
        rows[primary] = {**r}
        for alias in _service_match_keys(r.get("service", ""), r.get("domain", ""), r.get("id", "")):
            key_to_primary.setdefault(alias, primary)

    for check in registration.get("services", []):
        if check.get("status") != "found":
            continue
        candidates = _service_match_keys(
            check.get("service", ""),
            check.get("domain", ""),
            check.get("id", ""),
        )
        if not candidates:
            continue
        engine = check.get("engine", "Holehe")
        domain = check.get("domain", "")
        matched_primary = next((key_to_primary[k] for k in candidates if k in key_to_primary), None)
        if matched_primary is not None:
            old = rows[matched_primary]
            old["registration_status"] = "found"
            old["registration_evidence"] = check.get("reason", "")
            old["registration_source"] = engine
            old["registration_engine"] = engine
            if domain and not old.get("domain"):
                old["domain"] = domain
            if domain and not old.get("url"):
                old["url"] = f"https://{domain}"
        else:
            primary = candidates[0]
            rows[primary] = {"service": check.get("service") or domain, "kind": "registration", "domain": domain,
                             "url": f"https://{domain}" if domain else "", "date": "",
                             "evidence": check.get("reason", ""), "source": engine,
                             "registration_engine": engine}
            for alias in candidates:
                key_to_primary.setdefault(alias, primary)
    ordered = sorted(rows.values(), key=lambda r: (r["kind"] == "breach", r["service"].lower()))
    return {**services, "services": ordered, "count": len(ordered),
            "from_registration": sum(r["kind"] == "registration" or r.get("registration_status") == "found" for r in ordered)}


class EmailLookup:
    DISPOSABLE_DOMAINS = {
        "tempmail.com", "guerrillamail.com", "throwaway.email", "yopmail.com",
        "mailinator.com", "10minutemail.com", "trashmail.com", "sharklasers.com",
        "guerrillamailblock.com", "grr.la", "dispostable.com", "fakeinbox.com",
        "temp-mail.org", "emailondeck.com", "getnada.com", "mohmal.com",
        "maildrop.cc", "mintemail.com", "tempinbox.com", "burnermail.io",
    }

    PROVIDER_INFO = {
        "gmail.com": ("Google Gmail", "personal"),
        "googlemail.com": ("Google Gmail", "personal"),
        "yahoo.com": ("Yahoo Mail", "personal"),
        "outlook.com": ("Microsoft Outlook", "personal"),
        "hotmail.com": ("Microsoft Hotmail", "personal"),
        "live.com": ("Microsoft Live", "personal"),
        "icloud.com": ("Apple iCloud", "personal"),
        "me.com": ("Apple iCloud", "personal"),
        "protonmail.com": ("Proton Mail", "privacy"),
        "proton.me": ("Proton Mail", "privacy"),
        "tutanota.com": ("Tutanota", "privacy"),
        "aol.com": ("AOL Mail", "personal"),
        "zoho.com": ("Zoho Mail", "business"),
        "mail.ru": ("Mail.ru", "personal"),
        "yandex.com": ("Yandex Mail", "personal"),
        "gmx.com": ("GMX Mail", "personal"),
        "fastmail.com": ("Fastmail", "privacy"),
    }

    def __init__(self, hibp_api_key: Optional[str] = None):
        # Parameter kept so existing callers still construct; it is ignored.
        # Have I Been Pwned was removed because it is the only source here that
        # needs a paid subscription. XposedOrNot's check-email endpoint covers
        # the same job, "is this address in anything", without a key.
        del hibp_api_key

    # ── Format & provider analysis ───────────────────────────────
    def analyze(self, email: str) -> dict:
        local, _, domain = email.partition("@")
        provider_name, provider_type = self.PROVIDER_INFO.get(
            domain, ("Custom / corporate domain", "custom")
        )

        mx = _doh_query(domain, "MX")
        mx_records = []
        for record in mx:
            match = re.fullmatch(r"(\d+)\s+(\S+)", record.get("value", ""))
            if match:
                mx_records.append({"priority": int(match[1]), "host": match[2].rstrip(".") or "."})
        mx_records.sort(key=lambda r: (r["priority"], r["host"]))
        null_mx = any(r["priority"] == 0 and r["host"] == "." for r in mx_records)
        return {
            "email": email,
            "local_part": local,
            "domain": domain,
            "provider": provider_name,
            "provider_type": provider_type,
            "disposable": domain in self.DISPOSABLE_DOMAINS,
            "has_mx": bool(mx_records) and not null_mx,
            "mx_hosts": [r["value"] for r in mx],
            "mx_records": mx_records,
            "deliverable": False if null_mx else None,
            "mail_routing": "Domain rejects mail (null MX)" if null_mx else "MX hosts present; mailbox delivery not verified" if mx_records else "No MX hosts returned; delivery is unknown",
            "smtp": {"status": "not_checked", "detail": "SMTP mailbox verification has not run."},
            "plus_addressing": "+" in local,
            "format": self._format_hint(local),
        }

    @staticmethod
    def _format_hint(local: str) -> str:
        has_dot = "." in local
        has_num = any(c.isdigit() for c in local)
        if has_dot and not has_num:
            return "name-based"
        if has_num and len(local) <= 6:
            return "short-handle"
        return "generic"

    # ── Gravatar ─────────────────────────────────────────────────
    def gravatar(self, email: str) -> dict:
        digest = hashlib.md5(email.strip().lower().encode()).hexdigest()
        profile_url = f"https://en.gravatar.com/{digest}.json"
        avatar_url = f"https://www.gravatar.com/avatar/{digest}?s=400&d=404"
        result = {"exists": False, "profile_url": "", "avatar_url": "",
                  "display_name": "", "bio": "", "accounts": [], "status": "unavailable"}
        try:
            resp = requests.get(profile_url, headers=_HEADERS, timeout=_TIMEOUT)
            if resp.status_code == 200:
                entries = resp.json().get("entry")
                if not isinstance(entries, list) or not entries or not isinstance(entries[0], dict) or not entries[0]:
                    return result
                entry = entries[0]
                result["exists"] = True
                result["status"] = "found"
                result["display_name"] = entry.get("displayName", "")
                result["bio"] = (entry.get("aboutMe") or "")[:280]
                result["username"] = entry.get("preferredUsername", "")
                result["location"] = entry.get("currentLocation", "")
                result["profile_url"] = entry.get("profileUrl", profile_url)
                thumb = entry.get("thumbnailUrl") or avatar_url
                result["avatar_url"] = thumb.split("?")[0] + "?s=400"
                for acc in entry.get("accounts", [])[:12]:
                    result["accounts"].append({
                        "name": acc.get("name", acc.get("shortname", "")),
                        "url": acc.get("url", ""),
                    })
            elif resp.status_code == 404:
                result["status"] = "no_match"
            elif resp.status_code == 429:
                result["status"] = "rate_limited"
        except (requests.RequestException, ValueError, TypeError, AttributeError):
            pass
        return result

    # ── LeakCheck (free public breach API) ───────────────────────
    #
    # Rate limit, from LeakCheck's own docs: the Public API is allowed 1 request
    # per second. That is the only published figure, there is no documented
    # daily quota, and the body returned on a 429 is not documented either. So
    # a limit here clears in about a second, and any copy telling the user to
    # "come back tomorrow" would be inventing a cooldown that does not exist.
    # `retry_after` carries the server's own number when it sends one.
    def breaches(self, email: str) -> dict:
        result = {"checked": True, "breached": False, "count": 0,
                  "fields": [], "sources": [], "source_api": "LeakCheck",
                  "status": "ok"}
        try:
            resp = requests.get(
                "https://leakcheck.io/api/public",
                params={"check": email},
                headers=_HEADERS,
                timeout=_TIMEOUT,
            )
            if resp.status_code == 200:
                data = resp.json()
                if not isinstance(data, dict) or not isinstance(data.get("success"), bool) or data.get("error"):
                    raise ValueError("Unrecognized breach response")
                if data.get("success") and (not isinstance(data.get("found"), int) or data["found"] < 0):
                    raise ValueError("Unreadable breach count")
                if not isinstance(data.get("sources", []), list) or any(not isinstance(s, dict) for s in data.get("sources", [])):
                    raise ValueError("Unreadable breach sources")
                if data.get("success") and data.get("found", 0) > 0:
                    result["breached"] = True
                    result["count"] = data["found"]
                    result["fields"] = data.get("fields", [])
                    result["sources"] = [
                        {"name": s.get("name", "Unknown"), "date": s.get("date", "")}
                        for s in data.get("sources", [])
                    ]
                    # Sensitive breaches never appear (modules/sensitive_breaches.py).
                    # LeakCheck's row count and field list cannot be split per
                    # source, so when nothing else is left they go too.
                    kept, hidden = drop_sensitive(result["sources"])
                    if hidden:
                        result["sources"] = kept
                        if not kept:
                            result.update(breached=False, count=0, fields=[])
            elif resp.status_code == 429:
                result["status"] = "rate_limited"
                result["retry_after"] = _retry_after(resp)
                result["error"] = "Breach service is rate-limited."
            elif resp.status_code >= 500:
                result["status"] = "unavailable"
                result["error"] = "Breach service is having problems."
            else:
                result["status"] = "unavailable"
                result["error"] = f"Breach service answered {resp.status_code}."
        except (requests.RequestException, ValueError):
            result["status"] = "unavailable"
            result["error"] = "Breach service was unreachable or returned an unreadable reply."
        # "We could not ask" must never render as "you are clean".
        if result["status"] != "ok":
            result["checked"] = False
        return result

    # ── XposedOrNot check-email (free, no key) ───────────────────
    #
    # The fallback for when LeakCheck will not answer. Keyless, which is the
    # whole point: it replaced Have I Been Pwned here because HIBP needs a paid
    # subscription, and every other source in this app is free to call.
    #
    # Its contract, read off the live endpoint rather than assumed:
    #
    #   found   200 {"breaches": [["Adobe", "Dropbox", ...]], "email": "...",
    #                "status": "success"}
    #   clean   200 {"Error": "Not found", "email": null}
    #   blocked 200 text/html, a Cloudflare interstitial
    #
    # Two traps in that. `breaches` is a list CONTAINING one list, not a list of
    # names, so it needs flattening. And "Not found" arrives with HTTP 200 and
    # the word Error in it while actually being a clean result, reading it as
    # a failure would turn every unbreached address into "we could not check",
    # which is the same lie as the reverse, just in the other direction.
    #
    # It returns names only: no dates, no field classes. That is thinner than
    # breach-analytics, which runs separately in darkweb() and carries the
    # detail. This one exists to answer "is this address in anything" when the
    # primary source is throttled.
    def xposed_check_email(self, email: str) -> dict:
        out = {"source": "XposedOrNot", "status": "ok", "breached": False,
               "count": 0, "sources": []}
        try:
            resp = requests.get(
                f"https://api.xposedornot.com/v1/check-email/{email}",
                headers=_HEADERS,
                timeout=_TIMEOUT,
            )
            if resp.status_code == 429:
                out.update(status="rate_limited", retry_after=_retry_after(resp),
                           error="XposedOrNot is rate-limiting us.")
                return out
            if resp.status_code >= 500:
                out.update(status="unavailable", error="XposedOrNot is having problems.")
                return out
            if resp.status_code != 200:
                out.update(status="unavailable",
                           error=f"XposedOrNot answered {resp.status_code}.")
                return out

            # A bot check is served as HTML with a 200. Not an answer.
            if "json" not in resp.headers.get("Content-Type", "").lower():
                out.update(status="unavailable", error="XposedOrNot served a challenge page.")
                return out

            data = resp.json()
            if not isinstance(data, dict):
                out.update(status="unavailable", error="XposedOrNot sent an unreadable reply.")
                return out

            # The documented clean answer. Note it is keyed "Error".
            if data.get("Error"):
                if str(data["Error"]).strip().lower() != "not found":
                    out.update(status="unavailable", error="XposedOrNot could not complete the lookup.")
                return out
            if not isinstance(data.get("breaches"), list):
                out.update(status="unavailable", error="XposedOrNot sent an unrecognized reply.")
                return out
            if any(not isinstance(group, (str, list)) or
                   (isinstance(group, list) and any(not isinstance(n, str) for n in group))
                   for group in data["breaches"]):
                out.update(status="unavailable", error="XposedOrNot sent unreadable breach names.")
                return out

            names = []
            for group in data.get("breaches") or []:
                if isinstance(group, list):
                    names.extend(n for n in group if isinstance(n, str) and n.strip())
                elif isinstance(group, str) and group.strip():
                    names.append(group)

            seen, unique = set(), []
            for n in names:
                key = n.strip().lower()
                if key and key not in seen:
                    seen.add(key)
                    unique.append(n.strip())

            unique = [n for n in unique if not is_sensitive(n)]
            if unique:
                out.update(breached=True, count=len(unique),
                           sources=[{"name": n, "date": ""} for n in unique[:50]])
            return out
        except ValueError:
            out.update(status="unavailable", error="XposedOrNot sent malformed JSON.")
            return out
        except requests.RequestException:
            out.update(status="unavailable", error="XposedOrNot was unreachable.")
            return out

    # ── XposedOrNot breach analytics (free, no key) ──────────────
    def darkweb(self, email: str) -> dict:
        """
        Per-breach exposure detail from published breach corpora.

        This is the same class of data commercial "dark web monitoring"
        products resell: credentials recovered from dumps that were traded on
        criminal forums and later published. It is *not* a live crawl of onion
        services, no free source offers that, and the UI says so plainly.
        """
        result = {
            "checked": False, "status": "unavailable", "breached": False, "count": 0,
            "risk_label": "", "risk_score": 0, "records_exposed": 0,
            "breaches": [], "timeline": [], "exposed_data": [],
            "password_strength": {}, "pastes": 0, "source_api": "XposedOrNot",
        }
        try:
            resp = requests.get(
                "https://api.xposedornot.com/v1/breach-analytics",
                params={"email": email},
                headers=_HEADERS,
                timeout=_ANALYTICS_TIMEOUT,
            )
            if resp.status_code == 429:
                result.update(status="rate_limited", retry_after=_retry_after(resp),
                              error="Breach analytics rate-limited, try again shortly.")
                return result
            if resp.status_code != 200:
                result["error"] = f"Breach analytics answered {resp.status_code}."
                return result
            data = resp.json()
            if not isinstance(data, dict) or "ExposedBreaches" not in data:
                result["error"] = "Breach analytics returned an unrecognized reply."
                return result
            exposed = data.get("ExposedBreaches")
            if exposed is not None and not isinstance(exposed, dict):
                result["error"] = "Breach analytics returned an unreadable reply."
                return result
            if exposed is not None and "breaches_details" not in exposed:
                result["error"] = "Breach analytics returned incomplete breach details."
                return result
            details = (exposed or {}).get("breaches_details") or []
            if not isinstance(details, list) or any(not isinstance(b, dict) for b in details):
                result["error"] = "Breach analytics returned unreadable breach details."
                return result
            result.update(checked=True, status="ok")
        except (requests.RequestException, ValueError):
            result["error"] = "Breach analytics service was unreachable."
            return result

        # Sensitive breaches are dropped before anything is counted, so the
        # count, records and listed breaches never include them.
        details, hidden = drop_sensitive(details, "breach", "domain")

        # A clean address answers 200 with every member null, not 404.
        if not details:
            return result

        result["breached"] = True
        result["count"] = len(details)

        ranked = sorted(details, key=lambda b: _int(b.get("xposed_records")), reverse=True)
        result["records_exposed"] = sum(_int(b.get("xposed_records")) for b in details)
        result["breaches"] = [{
            "name": b.get("breach", ""),
            "domain": b.get("domain", ""),
            "date": str(b.get("xposed_date", "")),
            "records": _int(b.get("xposed_records")),
            "industry": b.get("industry", ""),
            "verified": str(b.get("verified", "")).lower() == "yes",
            "password_risk": b.get("password_risk", ""),
            "logo": b.get("logo", ""),
            "exposed": [p.strip() for p in str(b.get("xposed_data", "")).split(";") if p.strip()],
            "details": _clip(b.get("details", ""), 260),
        } for b in ranked[:_MAX_BREACH_DETAILS]]

        metrics = data.get("BreachMetrics") or {}
        risk = _first(metrics.get("risk"))
        result["risk_label"] = risk.get("risk_label", "")
        result["risk_score"] = _int(risk.get("risk_score"))
        result["password_strength"] = _first(metrics.get("passwords_strength"))

        # yearwise_details is {"y2007": 0, "y2008": 3, ...}, keep the years
        # that actually saw a breach so the client can chart them directly.
        years = _first(metrics.get("yearwise_details"))
        result["timeline"] = [
            {"year": int(k[1:]), "count": _int(v)}
            for k, v in sorted(years.items())
            if k.startswith("y") and k[1:].isdigit() and _int(v) > 0
        ]

        result["exposed_data"] = _flatten_categories(_first(metrics.get("xposed_data")))
        if hidden:
            # The provider's metrics were computed over every breach, including
            # the dropped ones. Rebuild what can be rebuilt from the kept rows,
            # and leave out the aggregate scores that cannot.
            years: dict = {}
            fields: dict = {}
            for b in details:
                year = str(b.get("xposed_date", ""))[:4]
                if year.isdigit():
                    years[int(year)] = years.get(int(year), 0) + 1
                for item in str(b.get("xposed_data", "")).split(";"):
                    if item.strip():
                        fields[item.strip()] = fields.get(item.strip(), 0) + 1
            result["timeline"] = [{"year": y, "count": c} for y, c in sorted(years.items())]
            result["exposed_data"] = sorted(({"name": n, "category": "", "count": c} for n, c in fields.items()),
                                            key=lambda x: x["count"], reverse=True)
            result.update(risk_label="", risk_score=0, password_strength={})
        result["pastes"] = _int((data.get("PastesSummary") or {}).get("cnt"))
        return result

    # ── GitHub commit-email search (official API) ────────────────
    @staticmethod
    def _github_fields(user: dict) -> dict:
        """Allowlist documented public fields; never forward raw user JSON."""
        text = lambda field, limit: _clip(user.get(field), limit)
        return {"display_name": text("name", 160), "bio": text("bio", 500),
                "location": text("location", 160), "company": text("company", 160),
                "website": text("blog", 500), "created_at": text("created_at", 40),
                "fields": {"ID": str(user["id"])} if isinstance(user.get("id"), int) else {},
                "profile_status": "ok", "stats": {
                    label: user[field] for field, label in (("public_repos", "Public repositories"),
                    ("followers", "Followers"), ("following", "Following"))
                    if isinstance(user.get(field), int) and not isinstance(user[field], bool) and user[field] >= 0}}

    def github(self, email: str) -> dict:
        """Exact public email evidence, with failures distinct from no match.

        Commit attribution is historical evidence, not proof of a current
        account email or ownership. Never infer a handle from the local part.
        """
        try:
            headers = {**_HEADERS, "Accept": "application/vnd.github+json",
                       "X-GitHub-Api-Version": "2022-11-28"}
            token = os.environ.get("GITHUB_TOKEN", "")
            if token:
                headers["Authorization"] = f"Bearer {token}"
            resp = requests.get(
                "https://api.github.com/search/users",
                params={"q": f'"{email}" in:email', "per_page": 5},
                headers=headers,
                timeout=_TIMEOUT,
            )
            if resp.status_code != 200:
                return {"status": "rate_limited" if resp.status_code in (403, 429) else "unavailable"}
            search = resp.json()
            if not isinstance(search.get("items"), list) or search.get("incomplete_results"):
                return {"status": "unavailable"}
            for item in search["items"]:
                login = item.get("login", "")
                if not re.fullmatch(r"[A-Za-z0-9-]+", login):
                    continue
                profile = requests.get(f"https://api.github.com/users/{login}", headers=headers, timeout=_TIMEOUT)
                if profile.status_code != 200:
                    return {"status": "rate_limited" if profile.status_code in (403, 429) else "unavailable"}
                user = profile.json()
                if str(user.get("email") or "").lower() == email.lower():
                    return {"status": "found", "username": login,
                            **self._github_fields(user),
                            "url": f"https://github.com/{login}", "avatar_url": user.get("avatar_url", ""),
                            "evidence": "Exact email published on this GitHub profile"}
            resp = requests.get("https://api.github.com/search/commits",
                                params={"q": f'author-email:"{email}"', "per_page": 10},
                                headers=headers, timeout=_TIMEOUT)
            if resp.status_code != 200:
                return {"status": "rate_limited" if resp.status_code in (403, 429) else "unavailable"}
            search = resp.json()
            if not isinstance(search.get("items"), list) or search.get("incomplete_results"):
                return {"status": "unavailable"}
            for item in search["items"]:
                author = item.get("author") or {}
                commit_author = (item.get("commit") or {}).get("author") or {}
                login = author.get("login", "")
                if str(commit_author.get("email") or "").lower() != email.lower() or not re.fullmatch(r"[A-Za-z0-9-]+", login):
                    continue
                result = {"status": "found", "username": login, "url": f"https://github.com/{login}",
                        "avatar_url": author.get("avatar_url", ""), "evidence_url": item.get("html_url", ""),
                        "commit_date": commit_author.get("date", ""), "profile_status": "unavailable",
                        "evidence": "Public commit with this exact author email, attributed by GitHub; current account email is unknown"}
                # Enrichment is optional: its failure must preserve exact commit evidence.
                try:
                    profile = requests.get(f"https://api.github.com/users/{login}", headers=headers, timeout=_TIMEOUT)
                    if profile.status_code == 200:
                        user = profile.json()
                        if isinstance(user, dict) and str(user.get("login", "")).lower() == login.lower():
                            result.update(self._github_fields(user))
                    elif profile.status_code in (403, 429):
                        result["profile_status"] = "rate_limited"
                except (requests.RequestException, ValueError, TypeError, AttributeError):
                    pass
                return result
            return {"status": "no_match"}
        except (requests.RequestException, ValueError, TypeError, AttributeError):
            return {"status": "unavailable"}

    # ── keys.openpgp.org (verifying keyserver) ───────────────────
    def pgp(self, email: str) -> dict:
        """
        keys.openpgp.org publishes an address only after its owner clicks a
        confirmation link, so a 200 here is the owner's own doing. Older
        SKS-style servers are not used: anyone can upload a key naming any
        address there. 404 means no confirmed key.
        """
        try:
            resp = requests.get(f"https://keys.openpgp.org/vks/v1/by-email/{email}",
                                headers=_HEADERS, timeout=6)
            if resp.status_code == 200 and "BEGIN PGP PUBLIC KEY" in resp.text[:200]:
                return {"exists": True, "status": "ok"}
            if resp.status_code == 404:
                return {"exists": False, "status": "ok"}
        except requests.RequestException:
            pass
        return {"exists": False, "status": "unavailable"}

    # ── Orchestration ────────────────────────────────────────────
    def scan(self, email: str, check_linked_accounts: bool = False) -> dict:
        errors = []

        def safely(name, method, defaults, nullable=False):
            try:
                value = method(email)
                if nullable and value is None:
                    return None
                if not isinstance(value, dict):
                    raise ValueError("Unreadable provider response")
                for key, default in defaults.items():
                    if key in value and isinstance(default, (dict, list)) and not isinstance(value[key], type(default)):
                        raise ValueError("Unreadable provider field")
                return {**defaults, **value}
            except Exception:  # A malformed provider response must not end a scan.
                message = f"{name} is currently unreachable or returned an unreadable reply. Displaying other results."
                errors.append({"source": name, "code": "unavailable",
                               "message": message, "retryable": True})
                return {**defaults, "status": "unavailable", "checked": False, "error": message}

        analysis = safely("Email analysis", self.analyze, {
            "email": email, "domain": email.partition("@")[2],
            "deliverable": None, "disposable": None,
        })
        gravatar = (safely("Gravatar", self.gravatar, {"exists": False, "accounts": []})
                    if check_linked_accounts else {"exists": False, "accounts": [], "status": "skipped"})
        breach_defaults = {"checked": False, "status": "unavailable", "breached": False,
                           "count": 0, "fields": [], "sources": []}
        breaches = safely("LeakCheck", self.breaches, breach_defaults)
        darkweb = safely("XposedOrNot analytics", self.darkweb, {
            "checked": False, "status": "unavailable", "breached": False, "count": 0,
            "risk_label": "", "risk_score": 0, "records_exposed": 0,
            "breaches": [], "timeline": [], "exposed_data": [], "password_strength": {},
        })
        # The fallback, not a parallel call. It runs when LeakCheck could not
        # answer, rate-limited, unreachable, or erroring, which is exactly
        # when a second opinion is worth having. When LeakCheck answered there
        # is nothing to cover for, and the request is skipped.
        fallback = (safely("XposedOrNot fallback", self.xposed_check_email, breach_defaults)
                    if breaches.get("status") != "ok"
                    else {"source": "XposedOrNot", "status": "skipped",
                          "breached": False, "count": 0, "sources": []})
        github_result = (safely("GitHub", self.github, {}, nullable=True)
                         if check_linked_accounts else {"status": "skipped"})
        github = github_result if github_result and github_result.get("username") else None
        pgp = (safely("OpenPGP", self.pgp, {"exists": False})
               if check_linked_accounts else {"exists": False, "status": "skipped"})
        services = _linked_services(gravatar, github, pgp, breaches, darkweb, fallback)
        from modules.registered_accounts import scan_registered_accounts
        registration = (scan_registered_accounts(email) if check_linked_accounts
                        else {"status": "skipped", "services": [], "checked": 0, "attempted": 0})
        services = _merge_registration_services(services, registration)
        if check_linked_accounts:
            for name, source in (("GitHub", github_result or {}), ("Gravatar", gravatar),
                                 ("OpenPGP", pgp), ("Registration checks", registration)):
                state = source.get("status", "ok")
                if source.get("partial") or state not in ("ok", "found", "no_match", "skipped"):
                    errors.append({"source": name, "code": state if state != "ok" else "partial",
                                   "message": f"{name} coverage is incomplete. Displaying completed findings.",
                                   "retryable": True})

        linked = []
        if gravatar["exists"]:
            linked.append("Gravatar")
        if github:
            linked.append("GitHub")
        for acc in gravatar.get("accounts", []):
            if acc.get("name"):
                linked.append(acc["name"])

        # Breach count = distinct named breaches across every source, not the
        # record tally. LeakCheck's "found" counts leaked *rows* (often
        # thousands for one address), so using it as a breach count both
        # overstated exposure and pinned the client's score to maximum.
        # Names go through _service_key because LeakCheck says "Canva.com"
        # where XposedOrNot says "Canva"; compared raw, one breach counted twice.
        names = {_service_key(s.get("name", ""))
                 for s in breaches.get("sources") or [] if s.get("name")}
        names |= {_service_key(b["name"]) for b in darkweb["breaches"] if b.get("name")}
        if fallback and fallback.get("status") == "ok":
            names |= {_service_key(s.get("name", ""))
                      for s in fallback.get("sources") or [] if s.get("name")}
        names.discard("")
        # darkweb["count"] covers every breach found, including any trimmed
        # from the detail list by _MAX_BREACH_DETAILS.
        breach_count = max(len(names), darkweb["count"])
        coverage = []
        for name, source in (("LeakCheck", breaches), ("XposedOrNot analytics", darkweb),
                             ("XposedOrNot fallback", fallback)):
            state = _source_status(source)
            coverage.append({"name": name, "status": state,
                             "checked": state == "ok" and source.get("checked", True),
                             "error": source.get("error"), "retry_after": source.get("retry_after")})
        completed = sum(c["checked"] for c in coverage)
        attempted = sum(c["status"] not in ("skipped", "unconfigured") for c in coverage)
        breached = bool(breaches.get("breached") or darkweb["breached"] or fallback.get("breached"))
        outcome = ("found" if breached else "unavailable" if not completed
                   else "incomplete" if completed < attempted else "no_match")
        for source in coverage:
            if source["status"] not in ("ok", "skipped", "unconfigured") and not any(
                    error["source"] == source["name"] for error in errors):
                errors.append({"source": source["name"], "code": source["status"],
                               "message": f"{source['name']} is currently unavailable. Displaying other results.",
                               "retryable": True, "retry_after": source["retry_after"]})

        return {
            "partial": bool(errors),
            "errors": errors,
            "query": {"email": email},
            "analysis": analysis,
            "gravatar": gravatar,
            "github": github,
            "registration_checks": registration,
            "account_checks": {"enabled": check_linked_accounts, "sources": [
                {"name": "GitHub", "status": (github_result or {}).get("status", "found" if github else "no_match")},
                {"name": "Gravatar", "status": gravatar.get("status", "found" if gravatar.get("exists") else "no_match")},
                {"name": "OpenPGP", "status": ("found" if pgp.get("exists") else "no_match")
                 if pgp.get("status", "ok") == "ok" else pgp["status"]},
            ]},
            "pgp": pgp,
            "linked_services": services,
            "breaches": breaches,
            "darkweb": darkweb,
            "fallback": fallback,
            "summary": {
                "linked_accounts": sorted(set(linked)),
                "linked_services_count": services["count"],
                "breached": breached,
                "breach_outcome": outcome,
                "breach_coverage": {"completed": completed, "attempted": attempted, "sources": coverage},
                # What the client needs to tell the user why a result is thin.
                # Without it, "no breaches found" and "nobody would answer us"
                # arrive on the screen looking identical.
                "breach_status": _worst_status(breaches, fallback, darkweb),
                "retry_after": max((c["retry_after"] or 0 for c in coverage), default=0) or None,
                "breach_count": breach_count,
                # Constant on purpose: a note that appeared only when something
                # was hidden would itself reveal a sensitive match.
                "sensitive_policy": POLICY_NOTE,
                "records_found": breaches.get("count", 0),
                "records_exposed": darkweb["records_exposed"],
                "risk_label": darkweb["risk_label"],
                "risk_score": darkweb["risk_score"],
                "deliverable": analysis["deliverable"],
                "disposable": analysis["disposable"],
            },
        }
