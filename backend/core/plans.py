"""Website scan access and paid credits.

Guests retain their daily free allowance for Quick scans across 100 platforms.
Free accounts get three standard/full username scans per UTC day, shared
with quick scans. Pro is sold as a recurring subscription (core.subscriptions)
or as a one-time pass that never renews (PASSES). Both include unlimited
Standard scans, Extended scans and Deep Search while they are active.
Previously granted packs retain unlimited standard scans after all Extended
credits have been spent. Late, verified payments still add credits at
/web/users/<uid>/extended/scans_left. Existing weekly/monthly passes keep
their remaining Extended scans and original expiry in the legacy pro record.

Extended credits are spent transactionally when an uncached scan starts,
and restored to the same allowance if its pipeline fails. A cached result
requires a credit to be available but does not spend it. Paid order markers
and credits are written in one transaction so verification and webhooks can
arrive in either order without double grants. Only historical orders use the legacy catalogs.
"""

import datetime as _dt
import hashlib
import hmac
import threading
import time

import config
from core.store import Abort, store

from modules.username_checker import STANDARD_LIMIT as STANDARD_PLATFORMS  # noqa: E402
from modules.sweep import TOTAL as FULL_PLATFORMS  # noqa: E402
from modules.sweep import EXTENDED_TOTAL as EXTENDED_PLATFORMS  # noqa: E402
GUEST_SCANS_PER_DAY = config.GUEST_SCANS_PER_DAY
FREE_STANDARD_SCANS_PER_DAY = 3
# One look at Extended for a free account that has never had Pro: a real scan
# of its own search, with most Extended-only finds locked (app._extended_preview).
PREVIEW_SOURCE = "extended_preview"
# PayPal collects a due payment up to about 14 hours after the period ends
# (measured on first charges, Dec 2026). Only after a full day is it overdue.
OVERDUE_GRACE_MS = 86_400_000
# One payment, full access until the end date, no renewal and no trial.
# Prices are in minor units, per provider.
PASSES = {
    "pass_week": {"id": "pass_week", "label": "Pro 7-day pass", "days": 7,
                  "paypal": 199, "razorpay": 14900},
    "pass_month": {"id": "pass_month", "label": "Pro 30-day pass", "days": 30,
                   "paypal": 399, "razorpay": 39900},
    "pass_year": {"id": "pass_year", "label": "Pro 1-year pass", "days": 365,
                  "paypal": 2299, "razorpay": 229900},
}


def pass_amount(plan_id, provider, site):
    if site == "myosintapp.com" and provider == "razorpay" and plan_id == "pass_week":
        return 9900
    return PASSES[plan_id][provider]


# Historical settlement only. These are never public offers.
LEGACY_PACKS = {
    "extended": {"id": "extended", "label": "Extended Scan Pack", "price_inr": 99,
                 "days": None, "full_scans": None, "extended_scans": 10,
                 "standard_scans_unlimited": True, "deep_search_enabled": True},
}
LEGACY_PLANS = {
    "weekly": {"id": "weekly", "label": "Pro Weekly", "price_inr": 99,
               "days": 7, "full_scans": 10, "extended_scans": 2},
    "monthly": {"id": "monthly", "label": "Pro Monthly", "price_inr": 299,
                "days": 30, "full_scans": 50, "extended_scans": 6},
}

_DAY_MS = 86_400_000


class NoAllowance(Exception):
    """Signed in, but no scans of this kind left. Carries the entitlements."""

    def __init__(self, ent: dict, scope: str = "full"):
        super().__init__(f"no {scope} scans left")
        self.entitlements = ent
        self.scope = scope


class GuestLimit(Exception):
    """A guest used today's scans."""


class StandardLimit(Exception):
    """A signed-in free account used its daily username allowance."""

    def __init__(self, ent: dict):
        super().__init__("standard daily limit reached")
        self.entitlements = ent


def _now_ms() -> int:
    return int(time.time() * 1000)




def _user_path(uid: str) -> str:
    return f"web/users/{uid}"


def _standard_day(now_ms: int) -> str:
    return _dt.datetime.fromtimestamp(now_ms / 1000, _dt.timezone.utc).strftime("%Y%m%d")


def _standard_reset(now_ms: int) -> int:
    now = _dt.datetime.fromtimestamp(now_ms / 1000, _dt.timezone.utc)
    tomorrow = now.replace(hour=0, minute=0, second=0, microsecond=0) + _dt.timedelta(days=1)
    return int(tomorrow.timestamp() * 1000)


def overdue(sub, now_ms=None) -> bool:
    """Approved, but the payment due was not collected, so there is no access.

    PayPal keeps such a subscription ACTIVE and retries for days; its API does
    not report the decline until the last retry. The clock is the evidence: the
    period ended over a day ago and no payment has extended it since.
    """
    now = now_ms if now_ms is not None else _now_ms()
    until = (sub or {}).get("until", 0)
    return (bool(until and sub.get("id") and sub.get("period"))
            and sub.get("status") in ("active", "pending", "suspended", "halted")
            and until < now - OVERDUE_GRACE_MS)


def _preview_available(record) -> bool:
    had_pro = any(record.get(key) for key in ("basic_trial_used", "pass", "pro", "extended"))
    return not had_pro and not record.get("extended_preview_used")


def entitlements(record, now_ms=None) -> dict:
    """What this account can do right now. Pure: no I/O."""
    now = now_ms if now_ms is not None else _now_ms()
    record = record or {}
    pro = record.get("pro") or {}
    pro_active = bool(pro) and pro.get("until", 0) > now
    pro_left = max(0, int(pro.get("scans_left", 0))) if pro_active else 0
    legacy_left = max(0, int(_extended_left(pro))) if pro_active else 0
    pack = record.get("extended") or {}
    pack_left = max(0, int(pack.get("scans_left", 0)))
    # Existing purchased packs already carry scans_left, including zero.
    # The paid standard benefit is not tied to remaining Extended credits.
    pack_purchased = "scans_left" in pack
    sub = record.get("subscription") or {}
    sub_active = sub.get("until", 0) > now
    sub_left = max(0, int(sub.get("scans_left", 0))) if sub_active else 0
    one_time = record.get("pass") or {}
    pass_active = one_time.get("until", 0) > now
    unlimited = pack_purchased or pro_active or sub_active or pass_active
    usage = record.get("standard_usage") or {}
    used = int(usage.get("used", 0)) if usage.get("day") == _standard_day(now) else 0
    free_left = max(0, FREE_STANDARD_SCANS_PER_DAY - used)
    return {
        "tier": "pro" if unlimited else "free",
        "plan": "basic" if sub_active else "pass" if pass_active else "extended" if pack_purchased else pro.get("plan") if pro_active else None,
        "subscription_scans_left": sub_left,
        "subscription_until": sub.get("until") if sub_active else None,
        "pass_until": one_time.get("until") if pass_active else None,
        "pass_plan": one_time.get("plan") if pass_active else None,
        "pro_until": pro.get("until") if pro_active else None,
        "pro_scans_left": pro_left,
        # Null means unmetered, not an exhausted allowance.
        "free_scans_left": free_left,
        "free_scans_total": FREE_STANDARD_SCANS_PER_DAY,
        "full_scans_left": None if unlimited else free_left,
        "full_scans_unlimited": unlimited,
        "standard_scans_unlimited": unlimited,
        "deep_search_enabled": unlimited,
        "standard_scans_left": None if unlimited else free_left,
        "standard_scans_per_day": None if unlimited else FREE_STANDARD_SCANS_PER_DAY,
        "standard_resets_at": None if unlimited else _standard_reset(now),
        # Counted credits from older purchases. Ignore them while this is true.
        "extended_scans_unlimited": sub_active or pass_active,
        "extended_scans_left": pack_left + legacy_left + sub_left,
        "extended_pack_scans_left": pack_left,
        "extended_legacy_scans_left": legacy_left,
        "extended_legacy_until": pro.get("until") if legacy_left else None,
        # Lets result pages offer the free trial only to accounts that still have it.
        "trial_eligible": not bool(record.get("basic_trial_used")),
        "extended_preview_available": _preview_available(record),
        "payment_overdue": not unlimited and overdue(sub, now),
    }


def _extended_left(pro: dict) -> int:
    if "extended_left" in pro:
        return int(pro["extended_left"])
    return LEGACY_PLANS.get(pro.get("plan"), {}).get("extended_scans", 0)


def get_account(uid: str, email: str = "", name: str = "") -> dict:
    """Read access metadata; profile details are retained only for purchasers."""
    record = store.get(_user_path(uid)) or {}
    # Recover an interrupted memory-only job using allowance metadata only.
    # A healthy active job still exists in the local queue and is never refunded here.
    from core import scan_jobs
    for job_id, receipt in list((record.get("scan_job_receipts") or {}).items()):
        if (receipt.get("ephemeral") and receipt.get("source") and
                not receipt.get("complete") and not receipt.get("refunded") and
                scan_jobs.get(job_id) is None):
            refund_full_scan(uid, receipt["source"], job_id=job_id)
            record = store.get(_user_path(uid)) or {}
    purchased = bool(record.get("extended") or record.get("pro") or record.get("pass") or
                     str((record.get("subscription") or {}).get("period", "")).startswith("paid:"))
    if purchased and (email or name):
        def touch(cur):
            cur = cur or {}
            if email:
                cur["email"] = email[:254]
            if name:
                cur["name"] = name[:120]
            return cur
        if email != record.get("email") or name != record.get("name"):
            record = store.transaction(_user_path(uid), touch)
    return {"uid": uid, "email": email or record.get("email", ""),
            "scan_count": int(record.get("scan_count", 0)), **entitlements(record)}


def record_scan(uid=None, job_id=None):
    """A single aggregate count, with no per-search records or timestamps."""
    path = _user_path(uid) if uid else "web/usage/guest"
    def increment(cur):
        cur = cur or {}
        if job_id:
            receipt = _job_receipt(cur, job_id)
            if receipt:
                if receipt.get("complete"):
                    return cur
                receipt["complete"] = True
        cur["scan_count"] = int(cur.get("scan_count", 0)) + 1
        return cur
    store.transaction(path, increment)


def _job_receipt(cur, job_id):
    if not job_id:
        return None
    return (cur.get("scan_job_receipts") or {}).get(job_id)


def job_receipt(uid, job_id):
    return _job_receipt(store.get(_user_path(uid)) or {}, job_id) if uid else None


def guest_job_path(ip):
    day = _dt.datetime.now(_dt.timezone.utc).strftime("%Y%m%d")
    return f"web/guest/{day}/{_guest_key(ip, day)}"


def _record_job(cur, job_id, source):
    if job_id:
        cutoff = _now_ms() - 2 * _DAY_MS
        receipts = {key: value for key, value in (cur.get("scan_job_receipts") or {}).items()
                    if value.get("at", 0) >= cutoff}
        receipts[job_id] = {"source": source, "at": _now_ms(), "refunded": False,
                            "ephemeral": True}
        cur["scan_job_receipts"] = receipts


def consume_standard_scan(uid: str, job_id=None):
    """Reserve a daily free scan atomically, or nothing for a paid account."""
    denied = {}
    spent = {}

    def fn(cur):
        cur = cur or {"created": _now_ms()}
        receipt = _job_receipt(cur, job_id)
        if receipt is not None:
            spent["source"] = receipt["source"]
            return cur
        now = _now_ms()
        ent = entitlements(cur, now)
        if ent["standard_scans_unlimited"]:
            spent["source"] = None
            _record_job(cur, job_id, None)
            return cur
        if ent["standard_scans_left"] <= 0:
            denied["ent"] = ent
            raise Abort()
        day = _standard_day(now)
        cur["standard_usage"] = {"day": day, "used": FREE_STANDARD_SCANS_PER_DAY - ent["standard_scans_left"] + 1}
        spent["source"] = "standard:" + day
        _record_job(cur, job_id, spent["source"])
        return cur

    try:
        store.transaction(_user_path(uid), fn)
    except Abort:
        raise StandardLimit(denied["ent"])
    return spent["source"]


def consume_extended_scan(uid: str, job_id=None):
    """Nothing for an active subscription or pass. Otherwise spend expiring
    legacy scans first, then a non-expiring pack credit, then the one preview
    a free account gets (PREVIEW_SOURCE: the caller must lock the report)."""
    denied = {}
    spent = {}

    def fn(cur):
        cur = cur or {"created": _now_ms()}
        receipt = _job_receipt(cur, job_id)
        if receipt is not None:
            spent["source"] = receipt["source"]
            return cur
        ent = entitlements(cur)
        if ent["extended_scans_unlimited"]:
            spent["source"] = None
            _record_job(cur, job_id, None)
            return cur
        if ent["extended_scans_left"] <= 0:
            if not ent["extended_preview_available"]:
                denied["ent"] = ent
                raise Abort()
            cur["extended_preview_used"] = _now_ms()
            spent["source"] = PREVIEW_SOURCE
        elif ent["extended_legacy_scans_left"] > 0:
            cur["pro"]["extended_left"] = ent["extended_legacy_scans_left"] - 1
            spent["source"] = "extended"
        else:
            cur["extended"]["scans_left"] = ent["extended_pack_scans_left"] - 1
            spent["source"] = "extended_pack"
        _record_job(cur, job_id, spent["source"])
        return cur

    try:
        store.transaction(_user_path(uid), fn)
    except Abort:
        raise NoAllowance(denied["ent"], "extended")
    return spent["source"]


def refund_full_scan(uid: str, source: str, job_id=None) -> None:
    """Give back a scan whose pipeline failed. Best effort."""
    if not uid or not source:
        return

    def fn(cur):
        if not cur:
            raise Abort()
        if job_id:
            receipt = _job_receipt(cur, job_id)
            if not receipt or receipt.get("refunded") or receipt.get("source") != source:
                raise Abort()
            receipt["refunded"] = True
        if source.startswith("standard:"):
            usage = cur.get("standard_usage") or {}
            if usage.get("day") == source.split(":", 1)[1]:
                usage["used"] = max(0, int(usage.get("used", 0)) - 1)
                cur["standard_usage"] = usage
        elif source.startswith("subscription:"):
            sub = cur.get("subscription") or {}
            if source == "subscription:" + sub.get("id", "") + ":" + sub.get("period", ""):
                sub["scans_left"] = int(sub.get("scans_left", 0)) + 1
        elif source == PREVIEW_SOURCE:
            cur.pop("extended_preview_used", None)
        elif source == "extended_pack":
            pack = cur.setdefault("extended", {})
            pack["scans_left"] = int(pack.get("scans_left", 0)) + 1
        elif source == "extended" and cur.get("pro"):
            cur["pro"]["extended_left"] = _extended_left(cur["pro"]) + 1
        return cur

    try:
        store.transaction(_user_path(uid), fn)
    except Exception:  # noqa: BLE001 - never fail a response over a refund
        pass


def grant_pass(uid: str, plan_id: str, payment_ref: str) -> bool:
    """
    Apply a paid pass exactly once per payment reference (a Razorpay or PayPal
    order id, or namespaced Buy Me a Coffee purchase id). Payment confirmations land here, in
    either order. The idempotency marker and entitlement update share one
    user-record transaction, so a failed database write cannot leave a payment
    marked as processed before its scans were granted. Returns True when the
    pass is active for this order, including a retry after a successful grant.
    """
    plan = (LEGACY_PACKS | LEGACY_PLANS | PASSES)[plan_id]
    ref_key = hashlib.sha256(payment_ref.encode()).hexdigest()[:40]
    payment_path = f"web/payments/{ref_key}"
    if store.get(payment_path) is not None:
        return False

    applied = {"value": False}

    def apply(cur):
        cur = cur or {"created": _now_ms()}
        payments = cur.get("payments") or {}
        if ref_key in payments:
            # A previous attempt committed the pass but failed before it could
            # write the compatibility ledger. Repair the ledger on retry
            # without adding scans a second time.
            applied["value"] = True
            return cur

        now = _now_ms()
        if plan_id in PASSES:
            # Days add up: a pass starts when the current access ends, so
            # nobody loses time by buying early.
            current = cur.get("pass") or {}
            start = max(now, current.get("until", 0), (cur.get("subscription") or {}).get("until", 0))
            cur["pass"] = {"plan": plan_id, "until": start + plan["days"] * _DAY_MS}
        elif plan_id in LEGACY_PACKS:
            pack = cur.setdefault("extended", {})
            pack["scans_left"] = int(pack.get("scans_left", 0)) + plan["extended_scans"]
        else:
            pro = cur.get("pro") or {}
            active = pro.get("until", 0) > now
            start = pro["until"] if active else now
            cur["pro"] = {
                "plan": plan_id if not active else _longer(pro.get("plan"), plan_id),
                "until": start + plan["days"] * _DAY_MS,
                "scans_left": (int(pro.get("scans_left", 0)) if active else 0) + plan["full_scans"],
                "extended_left": (_extended_left(pro) if active else 0) + plan["extended_scans"],
            }
        # RTDB transacts this marker and the allowance together, so concurrent
        # webhook and UI verification calls cannot grant this order twice.
        payments[ref_key] = True
        cur["payments"] = payments
        applied["value"] = True
        return cur

    store.transaction(_user_path(uid), apply)

    # Keep the shared ledger for operational lookup and compatibility. If
    # this write fails, a retry is still safe because the user record has the
    # idempotency marker already.
    def record(cur):
        return cur or {"uid": uid, "plan": plan_id, "ref": payment_ref, "at": _now_ms()}

    store.transaction(payment_path, record)
    return applied["value"]


def check_pass_purchase(uid: str) -> None:
    """Refuse a pass that would be paid for on top of a renewing subscription."""
    sub = (store.get(_user_path(uid)) or {}).get("subscription") or {}
    if sub.get("status") in ("active", "authenticated"):
        raise ValueError("You already have a Pro subscription that renews automatically. "
                         "Cancel it in Manage Pro first if you prefer a one-time pass.")


def _longer(a, b):
    return a if a and LEGACY_PLANS.get(a, {}).get("days", 0) >= LEGACY_PLANS[b]["days"] else b


# ── Guests ───────────────────────────────────────────────────────

_sweep_lock = threading.Lock()
_swept_day = {"day": ""}


def _guest_key(ip: str, day: str) -> str:
    # Keyed and rotated daily: the stored value cannot be turned back into an
    # address without the server's secret, and yesterday's key is useless.
    return hmac.new(config.SECRET_KEY.encode(), f"{day}|{ip}".encode(),
                    hashlib.sha256).hexdigest()[:32]


def consume_guest_scan(ip: str, job_id=None) -> int:
    """Count a guest scan. Returns scans left today; raises GuestLimit."""
    day = _dt.datetime.now(_dt.timezone.utc).strftime("%Y%m%d")
    _forget_old_days(day)
    left = {}

    def fn(cur):
        receipts = (cur.get("jobs") or {}) if isinstance(cur, dict) else {}
        used = int(cur.get("used", 0)) if isinstance(cur, dict) else int(cur or 0)
        if job_id in receipts:
            left["n"] = GUEST_SCANS_PER_DAY - used
            return cur
        if used >= GUEST_SCANS_PER_DAY:
            raise Abort()
        left["n"] = GUEST_SCANS_PER_DAY - used - 1
        if job_id or isinstance(cur, dict):
            if job_id:
                receipts[job_id] = True
            return {"used": used + 1, "jobs": receipts}
        return used + 1

    try:
        store.transaction(f"web/guest/{day}/{_guest_key(ip, day)}", fn)
    except Abort:
        raise GuestLimit()
    return left["n"]


def _forget_old_days(today: str) -> None:
    """Drop the day before yesterday's counters, once per process per day."""
    with _sweep_lock:
        if _swept_day["day"] == today:
            return
        _swept_day["day"] = today
    for back in range(2, 9):  # a week, in case the server slept through some
        old = (_dt.datetime.now(_dt.timezone.utc) - _dt.timedelta(days=back)).strftime("%Y%m%d")
        try:
            store.delete(f"web/guest/{old}")
        except Exception:  # noqa: BLE001 - housekeeping only
            pass
