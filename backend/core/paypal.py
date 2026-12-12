"""PayPal subscription transport and settlement of existing orders."""
import re
from decimal import Decimal, InvalidOperation

import requests
import config
from core import plans, store

PRICE = "3.99"
SUPPORTED_CURRENCIES = ("USD", "AUD", "CAD", "CHF", "CZK", "DKK", "EUR", "GBP",
                        "HKD", "HUF", "ILS", "JPY", "MXN", "NOK", "NZD", "PHP",
                        "PLN", "SEK", "SGD", "THB", "TWD")

# Two sites share this backend: the original myrecon.xyz and myosintapp.com
# (the MyOSINT build of the same frontend). A buyer returns to the site they
# started on. Only these exact origins are honoured; anything else, or no
# request at all, keeps the original site.
_SITES = {
    "https://www.myrecon.xyz": ("https://www.myrecon.xyz", "MyRecon"),
    "https://myrecon.xyz": ("https://www.myrecon.xyz", "MyRecon"),
    "https://www.myosintapp.com": ("https://www.myosintapp.com", "MyOSINT"),
    "https://myosintapp.com": ("https://www.myosintapp.com", "MyOSINT"),
}


def site():
    """(base URL, brand name) of the site that sent the current request."""
    try:
        from flask import has_request_context, request
        if has_request_context():
            origin = (request.headers.get("Origin") or "").strip().rstrip("/").lower()
            if origin in _SITES:
                return _SITES[origin]
    except Exception:  # noqa: BLE001 - outside Flask (CLI, tests) keep the default
        pass
    return _SITES["https://www.myrecon.xyz"]


class PayPalError(Exception):
    pass


class PayPalNotFound(PayPalError):
    """PayPal answered 404: the object does not exist (for example, a
    subscription the buyer never approved, which PayPal deletes)."""


def configured():
    return bool(config.PAYPAL_CLIENT_ID and config.PAYPAL_CLIENT_SECRET
                and config.PAYPAL_WEBHOOK_ID and config.PAYPAL_ENV in ("sandbox", "live")
                and store.persistent())


def enabled():
    # Sandbox credentials must never open sales on the public website.
    return configured() and (config.PAYPAL_ENV == "live" or config.DEV_TEST_ACCOUNT)


def _base():
    return "https://api-m.paypal.com" if config.PAYPAL_ENV == "live" else "https://api-m.sandbox.paypal.com"


def _request(method, path, **kwargs):
    try:
        response = requests.request(method, _base() + path, timeout=15, **kwargs)
        if response.status_code == 404:
            raise PayPalNotFound("PayPal could not find that record.")
        if response.status_code >= 400:
            raise PayPalError("PayPal request failed. Please try again.")
        if response.status_code == 204:
            return {}
        result = response.json()
        if not isinstance(result, dict):
            raise PayPalError("Invalid PayPal response.")
        return result
    except (requests.RequestException, ValueError):
        raise PayPalError("PayPal is unavailable. Please try again.") from None


def _call(method, path, request_id=None, **kwargs):
    token = _request("POST", "/v1/oauth2/token",
                     auth=(config.PAYPAL_CLIENT_ID, config.PAYPAL_CLIENT_SECRET),
                     data={"grant_type": "client_credentials"}).get("access_token")
    if not token:
        raise PayPalError("PayPal authentication failed.")
    headers = {"Authorization": "Bearer " + token, "Content-Type": "application/json",
               "Prefer": "return=representation"}
    if request_id:
        headers["PayPal-Request-Id"] = request_id
    return _request(method, path, headers=headers, **kwargs)


def _id(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Z0-9]{10,32}", value):
        raise ValueError("Invalid PayPal order.")
    return value


def _path(order_id):
    return "web/paypal_orders/" + config.PAYPAL_ENV + "/" + _id(order_id)


def _intent_amount(intent):
    # Orders initiated before multi-currency deployment did not store a price.
    if "currency" not in intent and "amount" not in intent:
        return "USD", Decimal(PRICE)
    currency, amount = intent["currency"], intent["amount"]
    if currency not in SUPPORTED_CURRENCIES or not isinstance(amount, str):
        raise ValueError("Invalid stored payment")
    value = Decimal(amount)
    if not value.is_finite() or value <= 0:
        raise ValueError("Invalid stored payment")
    return currency, value


def _matches_order(order, order_id, intent):
    try:
        currency, amount = _intent_amount(intent)
        units = order["purchase_units"]
        unit = units[0]
        return (order["id"] == order_id and order["intent"] == "CAPTURE" and len(units) == 1
                and unit["reference_id"] == "extended" and unit["custom_id"] == intent["binding"]
                and unit["amount"]["currency_code"] == currency
                and Decimal(unit["amount"]["value"]) == amount)
    except (KeyError, IndexError, TypeError, InvalidOperation, ValueError):
        return False


def _completed(order, order_id, intent):
    try:
        currency, amount = _intent_amount(intent)
        units = order["purchase_units"]
        unit = units[0]
        captures = unit["payments"]["captures"]
        capture = captures[0]
        return (_matches_order(order, order_id, intent) and order["status"] == "COMPLETED"
                and len(captures) == 1 and bool(capture["id"])
                and capture["status"] == "COMPLETED" and capture.get("final_capture") is True
                and capture["amount"]["currency_code"] == currency
                and Decimal(capture["amount"]["value"]) == amount)
    except (KeyError, IndexError, TypeError, InvalidOperation, ValueError):
        return False


def settle(order_id, uid=None, capture=False):
    path = _path(order_id)
    intent = store.store.get(path)
    if not isinstance(intent, dict) or (uid is not None and intent.get("uid") != uid):
        raise ValueError("PayPal checkout not found for this account.")
    if intent.get("applied"):
        return {"applied": True, "pending": False}
    order = _call("GET", "/v2/checkout/orders/" + order_id)
    if capture and order.get("status") == "APPROVED" and _matches_order(order, order_id, intent):
        try:
            _call("POST", "/v2/checkout/orders/" + order_id + "/capture",
                  request_id="capture-" + intent["binding"], json={})
        except PayPalError:
            # A timeout or parallel webhook may have captured it already.
            pass
        order = _call("GET", "/v2/checkout/orders/" + order_id)
    if not _completed(order, order_id, intent):
        return {"applied": False, "pending": True}
    plans.grant_pass(intent["uid"], "extended", "paypal:" + config.PAYPAL_ENV + ":" + order_id)
    store.store.transaction(path, lambda current: {**current, "applied": True})
    return {"applied": True, "pending": False}


def webhook(event, headers):
    fields = {"auth_algo": "Paypal-Auth-Algo", "cert_url": "Paypal-Cert-Url",
              "transmission_id": "Paypal-Transmission-Id",
              "transmission_sig": "Paypal-Transmission-Sig", "transmission_time": "Paypal-Transmission-Time"}
    payload = {key: headers.get(header, "") for key, header in fields.items()}
    if not all(payload.values()):
        raise ValueError("Invalid PayPal webhook signature.")
    payload.update(webhook_id=config.PAYPAL_WEBHOOK_ID, webhook_event=event)
    verified = _call("POST", "/v1/notifications/verify-webhook-signature", json=payload)
    if verified.get("verification_status") != "SUCCESS":
        raise ValueError("Invalid PayPal webhook signature.")
    if str(event.get("event_type", "")).startswith(("BILLING.SUBSCRIPTION.", "PAYMENT.SALE.")):
        from core import subscriptions
        return subscriptions.webhook("paypal", event)
    kind = event.get("event_type")
    resource = event.get("resource") or {}
    if kind == "CHECKOUT.ORDER.APPROVED":
        order_id = resource.get("id")
    elif kind == "PAYMENT.CAPTURE.COMPLETED":
        order_id = resource.get("supplementary_data", {}).get("related_ids", {}).get("order_id")
    else:
        return {"ignored": True}
    order_id = _id(order_id)
    if not store.store.get(_path(order_id)):
        return {"ignored": True}
    return settle(order_id, capture=kind == "CHECKOUT.ORDER.APPROVED")
