"""What happened to each checkout, kept for 90 days.

Answers two questions: which payment button did someone use, and did they hit an
error or just leave? A record is never read to decide access or payment, so a
missing one costs nothing. The provider's own record stays the only proof that
anything was paid.

One record per event under web/checkout_log/<India time>_<random>:

  created              checkout opened at PayPal or Razorpay, buyer sent there
  resumed              the same unfinished checkout was opened again
  rejected             our own rules refused it; `reason` is our message
  provider_error       PayPal or Razorpay refused or did not answer
  server_error         something failed on our side; `reason` is the error type
  returned_unapproved  back on the pricing page with the checkout unfinished
  approved             the provider confirmed it: a trial, first payment or pass began
  status_error         the subscription status could not be read, which also stops a new checkout
  confirm_error        PayPal did not answer while a paid pass was confirmed
  dismissed / failed / error   reported by the browser (myrecon.xyz only)

Records of one checkout share a `reference`. "created" without "approved" means
it was not completed, and "approved" outranks a "returned_unapproved" written
moments earlier, while the provider was still confirming. What PayPal or Razorpay
showed the buyer on their own page is not visible to us.

Never stored: name, email, IP address, browser details, payment details, the
provider's response, or any text sent by the browser.
"""
import hashlib
import logging
import re
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone

from core import paypal, plans, store

PREFIX = "web/checkout_log"
SIGNIN_PREFIX = "web/signin_log"  # written by signin_log.py, same key dates and retention
RETENTION_DAYS = 90  # stated in the privacy policy; change both together
METHODS = ("paypal", "card", "razorpay")
BROWSER_OUTCOMES = ("dismissed", "failed", "error")

INDIA = timezone(timedelta(hours=5, minutes=30))
_lock = threading.Lock()
_pruned_on = None
_seen = set()
log = logging.getLogger("myrecon.checkout")


def known_plan(plan):
    from core import subscriptions
    return isinstance(plan, str) and (plan in subscriptions.CATALOG or plan in plans.PASSES)


def _reason(error):
    """Why it failed, without copying anything a provider or a browser wrote."""
    if error is None:
        return {}
    if isinstance(error, ValueError):
        return {"reason": str(error)[:160]}  # our own fixed messages
    details = {key: getattr(error, key, None) for key in ("status", "reason", "debug_id")}
    details["reason"] = details["reason"] or type(error).__name__
    return {key: value for key, value in details.items() if value}


def run(target, work, name="checkout-log"):
    # Checkout must not wait for this. Memory is only used by tests and local
    # development, where finishing first keeps the result predictable.
    if target.backend == "memory":
        work()
    else:
        threading.Thread(target=work, name=name, daemon=True).start()


def record(uid, outcome, *, plan=None, provider=None, method=None, reference=None,
           error=None, source="server", once=None, site=None):
    """Save one event. Never raises and never delays a payment.

    `site` is for provider notices, which do not come from either website.
    `once` keeps a repeated event (a page that polls, a browser that retries)
    to a single record per India day.
    """
    try:
        now = time.time()
        stamp = datetime.fromtimestamp(now, INDIA)
        plan = plan if known_plan(plan) else "unknown"
        event = {"at": int(now * 1000), "uid": uid, "site": site or paypal.site_host(), "plan": plan,
                 "provider": provider or "unknown",
                 "method": method if method in METHODS else "unknown",
                 "outcome": outcome, "source": source}
        if reference:
            event["reference"] = reference
        event.update(_reason(error))
        if once is None:
            key = f"{stamp:%Y%m%dT%H%M%S}_{uuid.uuid4().hex[:6]}"
        else:
            identity = "|".join(str(part) for part in (uid, outcome, once))
            key = f"{stamp:%Y%m%d}_{hashlib.sha256(identity.encode()).hexdigest()[:12]}"
        if outcome.endswith("error") or outcome == "failed":
            log.warning("Checkout %s: %s %s %s status=%s reason=%s debug_id=%s", outcome, event["site"],
                        plan, event["method"], event.get("status"), event.get("reason"), event.get("debug_id"))
        target = store.store
    except Exception as exc:  # noqa: BLE001 - see docstring
        log.warning("Checkout record skipped (%s)", type(exc).__name__)
        return

    def work():
        try:
            if once is not None:
                with _lock:
                    if (id(target), key) in _seen:
                        return
                    if len(_seen) > 5000:
                        _seen.clear()
                    _seen.add((id(target), key))
            target.set(f"{PREFIX}/{key}", event)
        except Exception as exc:  # noqa: BLE001
            log.warning("Checkout record not saved (%s)", type(exc).__name__)
        prune(target, now)
    try:
        run(target, work)
    except Exception as exc:  # noqa: BLE001 - for example, no thread available
        log.warning("Checkout record not saved (%s)", type(exc).__name__)


def returned(uid, subscription):
    """The pricing page asked about a checkout that is still not approved."""
    sub = subscription or {}
    # At Razorpay "pending" means a failed renewal, never an unfinished checkout.
    unfinished = ("created",) if sub.get("provider") == "razorpay" else ("pending", "approval_pending")
    if sub.get("id") and sub.get("status") in unfinished and not sub.get("active"):
        record(uid, "returned_unapproved", plan=sub.get("plan"), provider=sub.get("provider"),
               reference=sub["id"], once=sub["id"])


def from_browser(uid, body):
    """A result only the browser can see. False when the report is not valid."""
    if (not isinstance(body, dict) or set(body) != {"plan", "method", "outcome"}
            or body["outcome"] not in BROWSER_OUTCOMES or body["method"] not in METHODS
            or not known_plan(body["plan"])):
        return False
    provider = "razorpay" if body["method"] == "razorpay" else "paypal"
    record(uid, body["outcome"], plan=body["plan"], provider=provider, method=body["method"],
           source="browser", once=body["plan"] + body["method"])
    return True


def prune(target=None, now=None):
    """Delete checkout and sign-in records past the retention period, at most once a day per process."""
    global _pruned_on
    try:
        target = target or store.store
        today = datetime.fromtimestamp(now or time.time(), INDIA)
        marker = (id(target), f"{today:%Y%m%d}")
        with _lock:
            if _pruned_on == marker:
                return
            _pruned_on = marker
        oldest = f"{today - timedelta(days=RETENTION_DAYS):%Y%m%d}"
        for prefix in (PREFIX, SIGNIN_PREFIX):
            for key in target.keys(prefix):
                if re.match(r"\d{8}[T_]", key) and key[:8] < oldest:
                    target.delete(f"{prefix}/{key}")
    except Exception as exc:  # noqa: BLE001
        log.warning("Checkout and sign-in record cleanup failed (%s)", type(exc).__name__)
