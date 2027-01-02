"""Recurring Pro billing. Provider records, never browser claims, grant access.

One active subscription per account; trial consumption and period credits are
atomic with the user's entitlement. Legacy packs are intentionally separate.
"""
import calendar
import json
from pathlib import Path
import hashlib
import re
import time
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from urllib.parse import urlsplit

import config
from core import checkout_log, notifications, paypal, plans, razorpay, store, trial_tracking

# New trials only. A trial already running keeps the length it was sold with
# (stored on its checkout intent; intents from before this field are 3 days).
TRIAL_DAYS = 3
LEGACY_TRIAL_DAYS = 3
TRIAL_SCANS = 3
# Prices for NEW checkouts. Extended scans are unlimited while a subscription
# is active (plans.entitlements). "scans" only fills the old counter, so a
# rollback to the metered version would not leave subscribers without credits.
CATALOG = {
    "monthly": {"amount": 399, "currency": "USD", "interval": "MONTH", "scans": 10},
    "yearly": {"amount": 2299, "currency": "USD", "interval": "YEAR", "scans": 120},
    "inr_monthly": {"amount": 39900, "currency": "INR", "interval": "MONTH", "scans": 10},
    "inr_yearly": {"amount": 229900, "currency": "INR", "interval": "YEAR", "scans": 120},
}
# What every subscription started before 2026-12-15 was sold at. Those keep
# renewing at this price at the provider, so their payments must be checked
# against it. Never edit these, and never reprice or deactivate an old plan at
# PayPal or Razorpay: live subscriptions still use them.
LEGACY_AMOUNTS = {"monthly": 399, "yearly": 1999, "inr_monthly": 29900, "inr_yearly": 199900}
TERMINAL = {"cancelled", "expired", "completed"}
BASE_URL = "https://www.myrecon.xyz/pricing"
# Razorpay limits a schedule to 100 years; both plans disclose a ten-year schedule.
RAZORPAY_TOTAL_COUNT = {"MONTH": 120, "YEAR": 10}
RAZORPAY_PERIOD = {"MONTH": "monthly", "YEAR": "yearly"}


def provider_for(key):
    return "razorpay" if key.startswith("inr_") else "paypal"


def amount_for(intent):
    """The price this subscription was sold at, in minor units."""
    return int(intent.get("amount") or LEGACY_AMOUNTS[intent["plan"]])


def _offer(key):
    """Resolve new checkout prices per request, without mutating the shared catalog."""
    offer = CATALOG[key]
    if key == "inr_monthly" and paypal.site_host() == "myosintapp.com":
        return {**offer, "amount": 29900}
    return offer


def _plan_name(provider, key, trial):
    """Names a provider plan by price and trial length, so an ID stored for an
    older offer (environment, catalog or cache) is never used for a new one."""
    name = key + "_" + str(_offer(key)["amount"])
    if provider == "razorpay":  # Razorpay trials are a delayed start, not a separate plan.
        return name
    return name + ("_trial_" + str(TRIAL_DAYS) + "d" if trial else "_paid")


def configured_plan(provider, key, trial=True):
    name = _plan_name(provider, key, trial)
    env = config.BILLING_PLAN_IDS.get(name)
    if env:
        return env
    catalog_file = Path(__file__).with_name("billing_catalog.json")
    catalog = json.loads(catalog_file.read_text()) if catalog_file.exists() else {}
    return catalog.get(_namespace(provider), {}).get(name, "")


def _razorpay_ready():
    return (razorpay.enabled() and store.persistent() and bool(config.RAZORPAY_WEBHOOK_SECRET)
            and (config.RAZORPAY_KEY_ID.startswith("rzp_live_") or config.DEV_TEST_ACCOUNT))


def enabled(provider, key=None):
    # A missing provider plan is created from the server catalog on first use
    # and verified against the advertised price before the buyer sees it.
    return paypal.enabled() if provider == "paypal" else provider == "razorpay" and _razorpay_ready()


def offers():
    return [{"id": key, "amount": _offer(key)["amount"], "currency": value["currency"],
             "interval": value["interval"], "extended_scans_unlimited": True,
             "trial_days": TRIAL_DAYS, "provider": provider_for(key),
             "enabled": enabled(provider_for(key), key)}
            for key, value in CATALOG.items()]


def _namespace(provider):
    account = config.PAYPAL_CLIENT_ID if provider == "paypal" else config.RAZORPAY_KEY_ID
    return provider + "_" + hashlib.sha256(account.encode()).hexdigest()[:16]


def _path(provider, sid):
    pattern = r"I-[A-Z0-9]{6,32}" if provider == "paypal" else r"sub_[A-Za-z0-9]{6,32}"
    if not isinstance(sid, str) or not re.fullmatch(pattern, sid):
        raise ValueError("Invalid subscription.")
    return "web/subscriptions/" + _namespace(provider) + "/" + sid


def _user(uid):
    return "web/users/" + uid


def _stamp(value):
    if not value:
        return 0
    if isinstance(value, (int, float)):
        return int(value * 1000)
    return int(datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp() * 1000)


def _period_end(start, interval):
    dt = datetime.fromtimestamp(start / 1000, timezone.utc)
    year, month = dt.year, dt.month
    if interval == "YEAR":
        year += 1
    else:
        month += 1
        if month == 13:
            year, month = year + 1, 1
    return int(dt.replace(year=year, month=month,
                          day=min(dt.day, calendar.monthrange(year, month)[1])).timestamp() * 1000)


def provision_plan(provider, key, trial):
    """Create immutable, server-priced provider plans, cached in persistent storage."""
    offer = _offer(key)
    path = "web/subscription_plans/" + _namespace(provider) + "/v2_" + _plan_name(provider, key, trial)
    cached = store.store.get(path)
    if cached:
        return cached["id"]
    if provider == "paypal":
        product_path = "web/subscription_plans/" + _namespace(provider) + "/product"
        product = store.store.get(product_path)
        if not product:
            product = paypal._call("POST", "/v1/catalogs/products", request_id="myrecon-basic-v1",
                                   json={"name": "MyRecon Basic", "type": "SERVICE", "category": "SOFTWARE"})
            store.store.set(product_path, {"id": product["id"]})
        cycles = []
        if trial:
            cycles.append({"frequency": {"interval_unit": "DAY", "interval_count": TRIAL_DAYS},
                           "tenure_type": "TRIAL", "sequence": 1, "total_cycles": 1,
                           "pricing_scheme": {"fixed_price": {"value": "0", "currency_code": "USD"}}})
        cycles.append({"frequency": {"interval_unit": offer["interval"], "interval_count": 1},
                       "tenure_type": "REGULAR", "sequence": len(cycles) + 1, "total_cycles": 0,
                       "pricing_scheme": {"fixed_price": {"value": f'{offer["amount"] / 100:.2f}', "currency_code": "USD"}}})
        result = paypal._call("POST", "/v1/billing/plans",
                              request_id="basic-v2-" + _plan_name(provider, key, trial),
                              json={"product_id": product["id"], "name": "Basic " + key,
                                    "status": "ACTIVE", "billing_cycles": cycles,
                                    "payment_preferences": {"auto_bill_outstanding": False,
                                                            "payment_failure_threshold": 1}})
    else:
        result = razorpay._call("POST", "/plans", json={"period": RAZORPAY_PERIOD[offer["interval"]], "interval": 1,
                               "item": {"name": "MyRecon Pro " + RAZORPAY_PERIOD[offer["interval"]],
                                        "amount": offer["amount"], "currency": offer["currency"]},
                               "notes": {"catalog": key}})
    store.store.set(path, {"id": result["id"]})
    return result["id"]


def _approval_url(result):
    url = next((x.get("href", "") for x in result.get("links", []) if x.get("rel") == "approve"), "")
    parsed = urlsplit(url)
    host = "www.paypal.com" if config.PAYPAL_ENV == "live" else "www.sandbox.paypal.com"
    if parsed.scheme != "https" or parsed.hostname != host or parsed.username or parsed.password or parsed.port not in (None, 443):
        raise ValueError("Subscription approval link unavailable. Check your account before trying again.")
    return url


def _plan(provider, key, trial):
    plan_id = configured_plan(provider, key, trial)
    if not plan_id:
        plan_id = provision_plan(provider, key, trial)
    # Validate configured plans against the advertised offer before asking for consent.
    offer = _offer(key)
    if provider == "razorpay":
        plan = razorpay._call("GET", "/plans/" + plan_id)
        item = plan.get("item") or {}
        valid = (plan.get("period") == RAZORPAY_PERIOD[offer["interval"]] and plan.get("interval") == 1
                 and item.get("amount") == offer["amount"] and item.get("currency") == offer["currency"])
    else:
        plan = paypal._call("GET", "/v1/billing/plans/" + plan_id)
        cycles = plan.get("billing_cycles") or []
        regular = cycles[-1] if cycles else {}
        price = (regular.get("pricing_scheme") or {}).get("fixed_price") or {}
        valid = (plan.get("status") == "ACTIVE" and len(cycles) == (2 if trial else 1)
                 and regular.get("tenure_type") == "REGULAR" and regular.get("total_cycles") == 0
                 and regular.get("frequency") == {"interval_unit": offer["interval"], "interval_count": 1}
                 and price.get("currency_code") == "USD"
                 and Decimal(str(price.get("value", "-1"))) == Decimal(offer["amount"]) / 100
                 and Decimal(str((plan.get("payment_preferences", {}).get("setup_fee") or {}).get("value", "0"))) == 0
                 and not plan.get("taxes"))
        if trial:
            first = cycles[0] if cycles else {}
            cost = (first.get("pricing_scheme") or {}).get("fixed_price") or {}
            valid = valid and (first.get("tenure_type") == "TRIAL" and first.get("total_cycles") == 1
                               and first.get("frequency") == {"interval_unit": "DAY", "interval_count": TRIAL_DAYS}
                               and Decimal(str(cost.get("value", "0"))) == 0)
    if not valid or plan.get("id") != plan_id:
        raise ValueError("The provider plan does not match the advertised price. Contact support.")
    return plan_id


def _close_unauthorized_razorpay(uid, pending):
    """Cancel a Razorpay checkout the customer never authorized, so another can start.

    Only Razorpay "created" (no mandate, nothing charged) qualifies. PayPal
    APPROVAL_PENDING cannot be cancelled through the API, and a later approval
    of an abandoned link would bill without access, so it is never replaced.
    Returns True only when the provider confirms the old checkout is terminal.
    """
    sid = pending.get("id")
    # The stored status must already show "created" from a provider refresh;
    # anything else is rejected without contacting a provider.
    if pending.get("provider") != "razorpay" or not sid or pending.get("status") != "created":
        return False
    refreshed = sync("razorpay", sid, uid)
    if refreshed.get("status") in TERMINAL and not refreshed.get("active"):
        return True
    if refreshed.get("status") != "created" or refreshed.get("active"):
        return False
    try:
        razorpay._call("POST", "/subscriptions/" + sid + "/cancel", json={"cancel_at_cycle_end": False})
    except razorpay.RazorpayError:
        pass
    refreshed = sync("razorpay", sid, uid)
    if refreshed.get("status") not in TERMINAL or refreshed.get("active"):
        raise ValueError("Your unfinished Razorpay checkout could not be closed. Resume it, or try again shortly.")
    return True


def _switchable_paypal(pending, record):
    """Whether an unapproved PayPal checkout may be left for another plan.

    PayPal cannot cancel an APPROVAL_PENDING subscription, so its link keeps
    working for a few hours. Only a free trial qualifies: approving that late
    charges nothing, which leaves time to settle it (_settle_superseded).
    Approving a checkout without a trial charges at once, so it stays blocked.
    `pending` must come from a refresh made for this request.
    """
    if (pending.get("provider") != "paypal" or pending.get("status") != "approval_pending"
            or pending.get("period") or record.get("basic_trial_used")):
        return False
    intent = store.store.get(_path("paypal", pending["id"])) or {}
    return intent.get("trial") is True


def _settle_superseded(uid, sid, intent, status):
    """A PayPal checkout the buyer had left for another plan has moved on.

    Returns True when it is now the account's subscription, so the caller goes
    on as usual. Otherwise it is cancelled at PayPal, so nobody pays for two.
    A failed cancel raises: the webhook then answers 502 and PayPal retries.
    """
    now = int(time.time() * 1000)
    outcome = {}

    def settle(cur):
        cur = cur or {}
        outcome["adopted"] = False
        left = dict(cur.get("superseded_checkouts") or {})
        sub = cur.get("subscription") or {}
        if status in TERMINAL:
            left.pop(sid, None)
        else:
            idle = (sub.get("status") in (*TERMINAL, None, "creating")
                    or (sub.get("provider") == "paypal" and sub.get("status") in UNAPPROVED))
            free = (idle and not sub.get("period") and sub.get("until", 0) <= now
                    and (cur.get("pass") or {}).get("until", 0) <= now
                    and cur.get("basic_trial_used") in (None, sid))
            if not free:
                return cur
            # The buyer approved this one while the newer checkout is still
            # unapproved. Keep what they approved; the newer one trades places.
            outcome["adopted"] = True
            left.pop(sid, None)
            if sub.get("id") and sub.get("status") in UNAPPROVED:
                left[sub["id"]] = now
            cur["subscription"] = {key: intent[key] for key in
                                   ("id", "binding", "provider", "plan", "amount", "created", "site", "trial")
                                   if key in intent}
            cur["subscription"].update(status="pending", until=0)
        cur["superseded_checkouts"] = left or None
        return cur
    store.store.transaction(_user(uid), settle)
    if outcome["adopted"]:
        return True
    if status not in TERMINAL:
        paypal._call("POST", "/v1/billing/subscriptions/" + sid + "/cancel",
                     json={"reason": "Replaced by another checkout on the same account"})
        _forget_superseded(uid, sid)
    store.store.transaction(_path("paypal", sid), lambda cur: {**(cur or {}), "status": "cancelled"})
    return False


def _forget_superseded(uid, sid):
    def forget(cur):
        cur = cur or {}
        left = {key: at for key, at in (cur.get("superseded_checkouts") or {}).items() if key != sid}
        cur["superseded_checkouts"] = left or None
        return cur
    store.store.transaction(_user(uid), forget)


def _check_superseded(uid, record):
    """Settle left checkouts when the buyer comes back, without waiting for a webhook."""
    for sid in list(record.get("superseded_checkouts") or {}):
        try:
            sync("paypal", sid, uid)
        except paypal.PayPalNotFound:
            _forget_superseded(uid, sid)  # PayPal deleted it, so it can no longer be approved
        except paypal.PayPalError:
            pass  # still listed: the webhook or the next visit tries again


def checkout(uid, key, email=""):
    if key not in CATALOG:
        raise ValueError("Unknown subscription plan.")
    provider = provider_for(key)
    if not enabled(provider, key):
        raise ValueError("This subscription checkout is temporarily unavailable.")
    existing = _release_stuck(uid, store.store.get(_user(uid)) or {})
    pending = existing.get("subscription") or {}
    if pending.get("id") and pending.get("plan") == key and pending.get("provider") == provider:
        refreshed = sync(provider, pending["id"], uid)
        if refreshed["status"] in ("pending", "approval_pending", "created"):
            intent = store.store.get(_path(provider, pending["id"]))
            # An unauthorized Razorpay checkout at an old price is closed below
            # and replaced. PayPal cannot close one, so it keeps its own terms.
            if provider == "paypal" or refreshed["status"] != "created" or amount_for(intent) == _offer(key)["amount"]:
                return {**_handoff(pending["id"], provider, intent), "resumed": True}
    existing = store.store.get(_user(uid)) or {}
    pending = existing.get("subscription") or {}
    leaving = None  # an unapproved PayPal trial the buyer is swapping for this plan
    # A PayPal checkout for another plan may have been abandoned and deleted at
    # PayPal; refreshing it closes it (see _close_abandoned_paypal). If PayPal
    # still holds it unapproved, a free trial can be swapped. If it was approved
    # meanwhile, the guard below refuses.
    if (pending.get("provider") == "paypal" and pending.get("id") and pending.get("status") in UNAPPROVED
            and pending.get("until", 0) <= time.time() * 1000):
        refreshed = None
        try:
            refreshed = sync("paypal", pending["id"], uid)
        except paypal.PayPalError:
            pass
        existing = store.store.get(_user(uid)) or {}
        pending = existing.get("subscription") or {}
        if refreshed and refreshed["id"] == pending.get("id") and _switchable_paypal(pending, existing):
            leaving = pending["id"]
    # An unauthorized Razorpay checkout for another plan or provider is closed
    # first; this is what lets a customer switch after abandoning Razorpay.
    if pending and pending.get("until", 0) <= time.time() * 1000 and _close_unauthorized_razorpay(uid, pending):
        existing = store.store.get(_user(uid)) or {}
        pending = existing.get("subscription") or {}
    # Reject an existing contract before making unrelated provider API calls.
    # The transaction below remains the final concurrency guard.
    if pending and not leaving and (pending.get("status") not in TERMINAL or pending.get("until", 0) > time.time() * 1000):
        raise ValueError("You already have a subscription or pending checkout. Manage it below before starting another.")
    if (existing.get("pass") or {}).get("until", 0) > time.time() * 1000:
        raise ValueError("Your one-time Pro pass is still active. Start a subscription after it ends, so you do not pay twice.")
    trial = not bool(existing.get("basic_trial_used"))
    plan_id = _plan(provider, key, trial)
    binding = uuid.uuid4().hex
    now = int(time.time() * 1000)
    site = paypal.site_host()
    def reserve(cur):
        cur = cur or {}
        sub = cur.get("subscription") or {}
        # Checked again here: an approval may have arrived since the refresh.
        swap = (leaving and sub.get("id") == leaving and sub.get("status") in UNAPPROVED
                and not sub.get("period") and sub.get("until", 0) <= now)
        if sub and not swap and (sub.get("status") not in TERMINAL or sub.get("until", 0) > now):
            raise ValueError("You already have a subscription or pending checkout. Manage it below before starting another.")
        if bool(cur.get("basic_trial_used")) == trial:
            raise ValueError("Your trial eligibility changed. Refresh before subscribing.")
        if swap:
            cur["superseded_checkouts"] = {**(cur.get("superseded_checkouts") or {}), leaving: now}
        cur["subscription"] = {"binding": binding, "provider": provider, "plan": key,
                               "amount": _offer(key)["amount"],
                               "status": "creating", "created": now, "until": 0, "site": site,
                               "trial": not bool(cur.get("basic_trial_used"))}
        return cur
    record = store.store.transaction(_user(uid), reserve)
    user_email = email or existing.get("email") or ""
    intent = {**record["subscription"], "uid": uid, "email": user_email}
    # On an ambiguous Razorpay timeout retain the reservation: automatically
    # retrying a non-idempotent create could leave two billable subscriptions.
    # PayPal bills nothing until the buyer approves through the link in its
    # answer, so a checkout that failed to arrive can never be paid.
    intent["provider_plan"] = plan_id
    if intent["trial"]:
        intent["trial_days"] = TRIAL_DAYS
    store.store.set("web/subscription_attempts/" + binding, intent)
    try:
        result = _create(provider, key, plan_id, binding, intent)
    except (paypal.PayPalError, razorpay.RazorpayError):
        if leaving or provider == "paypal":
            # The buyer never saw the new checkout, so put back what was there.
            _restore(uid, binding, pending)
        raise
    sid = result["id"]
    intent.update(id=sid, status="pending")
    store.store.set(_path(provider, sid), intent)
    def attach(cur):
        if (cur.get("subscription") or {}).get("binding") != binding:
            raise ValueError("Subscription reservation changed. Contact support.")
        cur["subscription"].update(id=sid, status="pending")
        return cur
    store.store.transaction(_user(uid), attach)
    url = _approval_url(result) if provider == "paypal" else None
    if url:
        store.store.transaction(_path(provider, sid), lambda cur: {**cur, "url": url})
    return _handoff(sid, provider, {**intent, "url": url})


def _restore(uid, binding, previous):
    """Undo a reservation whose checkout the buyer never received."""
    def restore(cur):
        cur = cur or {}
        if (cur.get("subscription") or {}).get("binding") != binding:
            return cur
        left = {key: at for key, at in (cur.get("superseded_checkouts") or {}).items()
                if key != (previous or {}).get("id")}
        cur["superseded_checkouts"] = left or None
        cur["subscription"] = previous or None
        return cur
    store.store.transaction(_user(uid), restore)


def _release_stuck(uid, record):
    """Free an account whose PayPal checkout never got an ID, such as after a restart.

    The buyer was never given an approval link, so nothing can be paid through
    it later. Without this, every new attempt is refused for good.
    """
    sub = (record or {}).get("subscription") or {}
    if (sub.get("provider") != "paypal" or sub.get("status") != "creating" or sub.get("id")
            or sub.get("created", 0) > time.time() * 1000 - STUCK_MS):
        return record
    _restore(uid, sub.get("binding"), None)
    return store.store.get(_user(uid)) or {}


def _create(provider, key, plan_id, binding, intent):
    """Create the subscription at the provider. Adds a Razorpay trial's end to the intent."""
    if provider == "paypal":
        site_base, brand = paypal.site()
        pricing = site_base + "/pricing"
        return paypal._call("POST", "/v1/billing/subscriptions", request_id=binding, json={
            # Send the plan as it is. From 23 to 26 December 2026 each checkout also
            # overrode the plan's failure threshold, and no buyer approved one.
            "plan_id": plan_id, "custom_id": binding,
            "application_context": {"brand_name": brand, "shipping_preference": "NO_SHIPPING",
                                    "user_action": "SUBSCRIBE_NOW", "return_url": pricing + "?subscription=return",
                                    "cancel_url": pricing + "?subscription=cancel"}})
    payload = {"plan_id": plan_id, "total_count": RAZORPAY_TOTAL_COUNT[CATALOG[key]["interval"]], "quantity": 1,
               "customer_notify": True, "notes": {"binding": binding}}
    if intent["trial"]:
        payload["start_at"] = int(time.time()) + TRIAL_DAYS * 86400
        intent["trial_until"] = payload["start_at"] * 1000
    return razorpay._call("POST", "/subscriptions", json=payload)


def _handoff(sid, provider, intent):
    """What the browser needs to open this checkout, on the terms it was made with."""
    offer = CATALOG[intent["plan"]]
    return {"id": sid, "provider": provider, "url": intent.get("url"),
            "key_id": config.RAZORPAY_KEY_ID if provider == "razorpay" else None,
            "trial": intent["trial"], "trial_until": intent.get("trial_until"),
            "trial_days": int(intent.get("trial_days") or LEGACY_TRIAL_DAYS) if intent["trial"] else 0,
            "amount": amount_for(intent), "currency": offer["currency"], "interval": offer["interval"]}


UNAPPROVED = ("pending", "approval_pending")
STUCK_MS = 10 * 60 * 1000  # far longer than any PayPal request can take


def _close_abandoned_paypal(sid, intent, observed):
    """Close a PayPal checkout the buyer never approved and PayPal has deleted.

    PayPal removes an APPROVAL_PENDING subscription a few hours after the buyer
    leaves without approving, and from then on answers 404. Left as "pending",
    that record made every status check, cancel and new checkout fail for the
    account. Only a record we never saw approved (no paid or trial period) is
    closed; it is marked "expired" (terminal), nothing was ever charged, and
    the trial stays unused. Returns None when the record does not qualify, so
    the caller re-raises the 404.
    """
    if intent.get("status") not in UNAPPROVED + ("expired",):
        return None
    now = int(time.time() * 1000)

    def close(cur):
        cur = cur or {}
        sub = cur.get("subscription") or {}
        if sub.get("id") == sid and sub.get("status") == "expired":
            return cur
        if (sub.get("id") != sid or sub.get("provider") != "paypal" or sub.get("status") not in UNAPPROVED
                or sub.get("period") or sub.get("until", 0) > now or cur.get("basic_trial_used") == sid):
            return cur
        sub.update(status="expired", observed=observed, checked_at=now, until=0)
        cur["subscription"] = sub
        return cur
    record = store.store.transaction(_user(intent["uid"]), close)
    sub = (record or {}).get("subscription") or {}
    if sub.get("id") != sid or sub.get("status") != "expired":
        return None
    store.store.transaction(_path("paypal", sid), lambda cur: {**(cur or {}), "status": "expired"})
    return public(record)


def sync(provider, sid, uid=None):
    path = _path(provider, sid)
    intent = store.store.get(path)
    if not intent or (uid is not None and uid != intent["uid"]):
        raise ValueError("Subscription not found for this account.")
    observed = time.time_ns()
    try:
        remote = (paypal._call("GET", "/v1/billing/subscriptions/" + sid) if provider == "paypal"
                  else razorpay._call("GET", "/subscriptions/" + sid))
    except paypal.PayPalNotFound:
        closed = _close_abandoned_paypal(sid, intent, observed)
        if closed is None:
            raise
        return closed
    binding = remote.get("custom_id") if provider == "paypal" else (remote.get("notes") or {}).get("binding")
    if remote.get("id") != sid or remote.get("plan_id") != intent["provider_plan"] or binding != intent["binding"]:
        raise ValueError("Subscription details do not match this checkout.")
    status = str(remote.get("status", "unknown")).lower()
    if provider == "paypal":
        account = store.store.get(_user(intent["uid"])) or {}
        if sid in (account.get("superseded_checkouts") or {}) and (
                status in UNAPPROVED or not _settle_superseded(intent["uid"], sid, intent, status)):
            return public(store.store.get(_user(intent["uid"])))
    offer = CATALOG[intent["plan"]]
    now = int(time.time() * 1000)
    until, period, count, trial_until = 0, None, 0, 0
    if provider == "paypal":
        billing = remote.get("billing_info") or {}
        payment = billing.get("last_payment") or {}
        amount = payment.get("amount") or {}
        paid_at = _stamp(payment.get("time"))
        paid = (paid_at and amount.get("currency_code") == "USD"
                and Decimal(str(amount.get("value", "0"))) == Decimal(amount_for(intent)) / 100)
        if paid:
            until = _period_end(paid_at, offer["interval"])
            next_bill = _stamp(billing.get("next_billing_time"))
            if paid_at < next_bill <= until + 86400000:
                until = next_bill
            period, count = "paid:" + str(paid_at), offer["scans"]
        elif intent["trial"] and status == "active":
            start = _stamp(remote.get("start_time"))
            days = int(intent.get("trial_days") or LEGACY_TRIAL_DAYS)
            trial_until = start + days * 86400000 if start else 0
            if start <= now < trial_until:
                until, period, count = trial_until, "trial", TRIAL_SCANS
    else:
        if int(remote.get("paid_count") or 0) > 0:
            start, end = _stamp(remote.get("current_start")), _stamp(remote.get("current_end"))
            if start and end and end <= _period_end(start, offer["interval"]) + 86400000:
                until, period, count = end, "paid:" + str(start), offer["scans"]
        elif intent["trial"] and status in ("authenticated", "active"):
            trial_until = intent.get("trial_until", 0)
            if now < trial_until:
                until, period, count = trial_until, "trial", TRIAL_SCANS

    first = {"period": False}

    def apply(cur):
        first["period"] = False  # a conflicting write runs this again
        cur = cur or {}
        sub = cur.get("subscription") or {}
        if sub.get("id") != sid or sub.get("provider") != provider or sub.get("observed", 0) > observed:
            return cur
        # A cancellation is terminal, even when an older provider GET finishes late.
        if sub.get("status") in TERMINAL and status not in TERMINAL:
            return cur
        sub.update(status=status, observed=observed, checked_at=now)
        # PayPal can hold a suspended subscription that has been paid, for example when
        # its unpaid balance is collected from the dashboard. That payment buys its period.
        paid_while_suspended = status == "suspended" and str(period).startswith("paid:") and until > now
        if period and until > now and (paid_while_suspended or status not in ("suspended", "halted", "expired")):
            if period == "trial" and cur.get("basic_trial_used") not in (None, sid):
                return cur
            if sub.get("period") != period and until > sub.get("until", 0):
                first["period"] = not sub.get("period")
                sub.update(period=period, scans_left=count, until=until)
            if intent["trial"]:
                cur["basic_trial_used"] = sid
            if period == "trial":
                sub["trial_until"] = trial_until
        if status in ("suspended", "halted", "expired") and not paid_while_suspended:
            sub["until"] = min(sub.get("until", 0), now)
        cur["subscription"] = sub
        return cur
    record = store.store.transaction(_user(intent["uid"]), apply)
    if first["period"]:
        checkout_log.record(intent["uid"], "approved", plan=intent["plan"], provider=provider,
                            reference=sid, once=sid, site=intent.get("site"))

    # Track free trial lifecycle and dispatch notifications
    user_email = intent.get("email")
    if not user_email:
        u_rec = store.store.get(_user(intent["uid"])) or {}
        user_email = u_rec.get("email", "")
    if not user_email and isinstance(remote, dict):
        subscriber = remote.get("subscriber") or {}
        user_email = subscriber.get("email_address") or (remote.get("notes") or {}).get("email", "")

    if intent.get("trial") and period == "trial":
        trial_rec, is_new = trial_tracking.record_trial_started(
            provider=provider,
            sid=sid,
            uid=intent["uid"],
            plan=intent["plan"],
            email=user_email,
            trial_until=trial_until,
        )
        if is_new:
            summary = trial_tracking.get_summary()
            notifications.dispatch_trial_started(trial_rec, summary)
    elif intent.get("trial") and period and str(period).startswith("paid:"):
        trial_rec, is_new = trial_tracking.record_trial_converted(
            provider=provider,
            sid=sid,
            amount=amount_for(intent),
            currency=offer["currency"],
            email=user_email,
        )
        if is_new:
            summary = trial_tracking.get_summary()
            notifications.dispatch_trial_converted(trial_rec, summary)
    elif intent.get("trial") and status in TERMINAL and not (period and str(period).startswith("paid:")):
        trial_rec, is_new = trial_tracking.record_trial_cancelled(
            provider=provider,
            sid=sid,
            reason=f"Provider status: {status}",
        )
        if is_new:
            summary = trial_tracking.get_summary()
            notifications.dispatch_trial_cancelled(trial_rec, summary)
    elif intent.get("trial") and status in ("expired", "suspended", "halted") and not (period and str(period).startswith("paid:")):
        trial_tracking.record_trial_expired(provider, sid)

    result = public(record)
    if result and provider == "paypal" and status == "approval_pending":
        result["approval_url"] = intent.get("url")
    return result


def close_overdue(uid, confirmed):
    """Cancel an unpaid subscription so its owner can buy a pass instead.

    It runs before any order is created: otherwise a later retry could charge
    the same person a second time. The provider is asked first, because the
    missing payment may have arrived since we last looked.
    """
    sub = (store.store.get(_user(uid)) or {}).get("subscription") or {}
    if not plans.overdue(sub):
        return
    if not confirmed:
        raise ValueError("Your last subscription payment did not go through. Confirm that the unpaid "
                         "subscription should be closed, then pay once instead.")
    fresh = current(uid)
    if fresh["overdue"]:
        cancel(uid, fresh["id"])


def public(record):
    sub = (record or {}).get("subscription") or {}
    if not sub:
        return None
    result = {key: sub.get(key) for key in ("id", "provider", "plan", "status", "until", "trial_until", "scans_left", "period")}
    if sub.get("plan") in CATALOG:
        result["amount"] = amount_for(sub)  # older subscribers keep seeing the price they pay
    result["active"] = sub.get("until", 0) > time.time() * 1000
    result["overdue"] = plans.overdue(sub)
    result["trial_eligible"] = not bool((record or {}).get("basic_trial_used"))
    return result


def current(uid, refresh=True):
    record = store.store.get(_user(uid)) or {}
    if refresh:
        record = _release_stuck(uid, record)
    if refresh and record.get("superseded_checkouts"):
        _check_superseded(uid, record)
        record = store.store.get(_user(uid)) or {}
    sub = record.get("subscription") or {}
    if refresh and sub.get("id") and sub.get("status") not in TERMINAL:
        return sync(sub["provider"], sub["id"], uid)
    return public(record)


def cancel(uid, expected_id=None):
    sub = current(uid)
    if not sub or not sub.get("id"):
        raise ValueError("No cancellable subscription found. If checkout is still being prepared, contact support.")
    if expected_id is not None and sub["id"] != expected_id:
        raise ValueError("Your subscription changed. Check subscription status before cancelling.")
    if sub["status"] in TERMINAL:
        return sub
    provider, sid = sub["provider"], sub["id"]
    if provider == "paypal" and sub["status"] == "approval_pending":
        raise ValueError("PayPal checkout has not been approved; no recurring payment is authorized. Resume the pending checkout to finish approval. Active subscriptions can be cancelled here.")

    intent = store.store.get(_path(provider, sid)) or {}
    is_trial_cancel = bool(intent.get("trial")) and not str(sub.get("period", "")).startswith("paid:")

    if provider == "paypal":
        paypal._call("POST", "/v1/billing/subscriptions/" + sid + "/cancel",
                     json={"reason": "Cancelled by the account owner"})
    else:
        razorpay._call("POST", "/subscriptions/" + sid + "/cancel", json={"cancel_at_cycle_end": False})
    def mark(cur):
        if (cur.get("subscription") or {}).get("id") == sid:
            cur["subscription"]["status"] = "cancelled"
        return cur
    result = public(store.store.transaction(_user(uid), mark))
    if is_trial_cancel:
        trial_rec, is_new = trial_tracking.record_trial_cancelled(
            provider=provider,
            sid=sid,
            reason="Cancelled by account owner on website",
        )
        if is_new:
            summary = trial_tracking.get_summary()
            notifications.dispatch_trial_cancelled(trial_rec, summary)
    return result


def webhook(provider, event):
    """Called only AFTER existing provider signature verification."""
    if provider == "paypal":
        resource = event.get("resource") or {}
        sid = resource.get("billing_agreement_id") or (resource.get("id") if str(event.get("event_type", "")).startswith("BILLING.SUBSCRIPTION.") else None)
    else:
        sid = (((event.get("payload") or {}).get("subscription") or {}).get("entity") or {}).get("id")
    if not sid or not store.store.get(_path(provider, sid)):
        return {"ignored": True}
    result = sync(provider, sid)
    if provider == "paypal" and event.get("event_type") in ("PAYMENT.SALE.REFUNDED", "PAYMENT.SALE.REVERSED"):
        intent = store.store.get(_path(provider, sid))
        def revoke(cur):
            if (cur.get("subscription") or {}).get("id") == sid:
                cur["subscription"]["until"] = 0
            return cur
        result = public(store.store.transaction(_user(intent["uid"]), revoke))
    return {"subscription": result}


def register(app, require_user):
    from flask import request
    from core import responses

    @app.route("/api/billing/subscriptions", methods=["GET", "POST", "OPTIONS"])
    @app.route("/api/billing/subscriptions/cancel", methods=["POST", "OPTIONS"])
    def subscription_api():
        if request.method == "OPTIONS":
            return "", 204
        user = require_user()
        uid = user["sub"]
        email = user.get("email", "")
        if not store.persistent():
            return responses.error("Accounts are unavailable.", status=503)
        starting = request.method == "POST" and not request.path.endswith("/cancel")
        attempt = {}

        def failed(outcome, exc):
            if starting:
                checkout_log.record(uid, outcome, error=exc, **attempt)
            elif request.method == "GET":
                checkout_log.record(uid, "status_error", error=exc, once="status")
        try:
            if request.path.endswith("/cancel"):
                body = request.get_json(silent=True)
                expected_id = body.get("subscription_id") if isinstance(body, dict) else None
                result = {"subscription": cancel(uid, expected_id)}
            elif request.method == "GET":
                result = {"subscription": current(uid)}
                checkout_log.returned(uid, result["subscription"])
                if enabled("paypal"):
                    # The SDK needs the public app ID for the same account as the plans.
                    result["paypal_client_id"] = config.PAYPAL_CLIENT_ID
            else:
                body = request.get_json(silent=True) or {}
                if isinstance(body, dict) and checkout_log.known_plan(body.get("plan")):
                    provider = provider_for(body["plan"])
                    # Which button was used. Pages cached from before this field omit it.
                    attempt = {"plan": body["plan"], "provider": provider,
                               "method": provider if provider == "razorpay" else body.get("method")}
                if not isinstance(body, dict) or body.get("consent") is not True:
                    raise ValueError("Please accept the recurring billing terms before continuing.")
                result = checkout(uid, body.get("plan"), email=email)
                checkout_log.record(uid, "resumed" if result.pop("resumed", False) else "created",
                                    reference=result.get("id"), **attempt)
            response, status = responses.ok(result)
            response.headers["Cache-Control"] = "no-store"
            return response, status
        except ValueError as exc:
            failed("rejected", exc)
            return responses.error(str(exc), status=400)
        except (paypal.PayPalError, razorpay.RazorpayError) as exc:
            failed("provider_error", exc)
            return responses.error("The payment provider is unavailable. Check subscription status before retrying; contact support if checkout remains pending.", status=502)
        except Exception as exc:
            failed("server_error", exc)
            raise

    @app.route("/api/billing/analytics/trials", methods=["GET", "OPTIONS"])
    def trial_analytics_api():
        if request.method == "OPTIONS":
            return "", 204

        authorized = False
        if config.DEV_TEST_ACCOUNT:
            authorized = True

        auth_header = request.headers.get("Authorization", "")
        if auth_header and not authorized:
            try:
                user = require_user()
                user_email = (user.get("email") or "").strip().casefold()
                allowed_operator = (config.SCAN_WORKER_OPERATOR_EMAIL or "").strip().casefold()
                allowed_notify = (config.NOTIFICATION_EMAIL_TO or "").strip().casefold()
                if (allowed_operator and user_email == allowed_operator) or (allowed_notify and user_email == allowed_notify):
                    authorized = True
            except Exception:
                pass

        token = request.headers.get("X-Admin-Token") or request.args.get("token")
        if not token and auth_header.startswith("Bearer "):
            token = auth_header.partition(" ")[2].strip()
        if token and not authorized:
            expected_token = config.TRIAL_ANALYTICS_TOKEN or config.SCAN_WORKER_STATUS_TOKEN
            if expected_token and token == expected_token:
                authorized = True

        if not authorized:
            return responses.error("Unauthorized to access trial analytics.", status=403, code="unauthorized")

        try:
            limit = min(200, max(1, int(request.args.get("limit", 50))))
        except (ValueError, TypeError):
            limit = 50

        report = trial_tracking.get_full_report(limit=limit)
        response, status = responses.ok(report)
        response.headers["Cache-Control"] = "no-store"
        return response, status
