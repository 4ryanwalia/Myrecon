"""Which site each sign-in came from, kept for 90 days.

Both sites share one sign-in list, and that list does not say where a person
signed in. One record per sign-in under
web/signin_log/<India time>_<site>_<start of the account ID>, so the database
lists a day together and answers the question without opening a record.

The time is Google's own sign-in time, read from the verified token, and never
the time of the visit. Opening more pages therefore repeats the same record
instead of adding one. A record is never read to decide access.

Never stored: name, email, IP address, browser details or searches.
"""
import logging
import time
from datetime import datetime

from core import checkout_log, paypal, store

PREFIX = checkout_log.SIGNIN_PREFIX
_seen = set()
log = logging.getLogger("myrecon.signin")


def record(user):
    """Save where this account signed in. Never raises and never delays the page."""
    try:
        site, uid, signed_in = paypal.site_host(), user["sub"], user.get("auth_time")
        now = time.time()
        if (site == "unknown" or not isinstance(signed_in, int) or any(c in uid for c in "/.#$[]")
                or signed_in < now - checkout_log.RETENTION_DAYS * 86400):
            return
        stamp = datetime.fromtimestamp(signed_in, checkout_log.INDIA)
        key = f"{stamp:%Y%m%dT%H%M%S}_{site.split('.')[0]}_{uid[:8]}"
        target = store.store
        if (id(target), key) in _seen:
            return
    except Exception as exc:  # noqa: BLE001 - see docstring
        log.warning("Sign-in record skipped (%s)", type(exc).__name__)
        return

    def work():
        try:
            target.set(f"{PREFIX}/{key}", {"at": signed_in * 1000, "uid": uid, "site": site})
            # Only now, so a failed save is tried again on the next page.
            if len(_seen) > 5000:
                _seen.clear()
            _seen.add((id(target), key))
        except Exception as exc:  # noqa: BLE001
            log.warning("Sign-in record not saved (%s)", type(exc).__name__)
        checkout_log.prune(target, now)
    try:
        checkout_log.run(target, work, "signin-log")
    except Exception as exc:  # noqa: BLE001 - for example, no thread available
        log.warning("Sign-in record not saved (%s)", type(exc).__name__)
