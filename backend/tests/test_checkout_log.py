"""Checkout records: complete enough to explain a drop-off, never in the way of a payment."""
import json
from datetime import datetime, timedelta, timezone

import pytest
import requests

import app as app_module
import config
from core import checkout_log, paypal, plans, razorpay, store, subscriptions as sub

NOW = 1798006861  # 23 Dec 2026, 11:51:01 in India
UID = "dev-test-user"
SID = "I-TEST12345678"
ORDER = "5O190127TN364715T"
MYRECON = {"Origin": "https://www.myrecon.xyz"}
MYOSINT = {"Origin": "https://www.myosintapp.com"}
SUBSCRIBE = "/api/billing/subscriptions"
OUTCOME = "/api/billing/checkout-outcome"
KEYS = {"at", "uid", "site", "plan", "provider", "method", "outcome", "source"}


@pytest.fixture(autouse=True)
def setup(monkeypatch):
    mem = store._MemoryStore()
    monkeypatch.setattr(store, "store", mem)
    monkeypatch.setattr(plans, "store", mem)
    monkeypatch.setattr(store, "persistent", lambda: True)
    monkeypatch.setattr(checkout_log, "_seen", set())
    monkeypatch.setattr(checkout_log, "_pruned_on", None)
    monkeypatch.setattr(sub.time, "time", lambda: NOW)
    monkeypatch.setattr(plans, "_now_ms", lambda: NOW * 1000)
    monkeypatch.setattr(sub, "_plan", lambda *a: "P-PLAN")
    for name, value in {"DEV_TEST_ACCOUNT": True, "RATE_LIMIT_ENABLED": False, "PAYPAL_CLIENT_ID": "client",
                        "PAYPAL_CLIENT_SECRET": "secret", "PAYPAL_WEBHOOK_ID": "webhook", "PAYPAL_ENV": "sandbox",
                        "RAZORPAY_KEY_ID": "rzp_test_key", "RAZORPAY_KEY_SECRET": "secret",
                        "RAZORPAY_WEBHOOK_SECRET": "hook",
                        "BILLING_PLAN_IDS": {"monthly_399_trial_3d": "P-PLAN", "inr_monthly_39900": "plan_basic"},
                        }.items():
        monkeypatch.setattr(config, name, value)
    return mem


@pytest.fixture
def client():
    app_module.app.testing = False  # an unexpected failure must become a 500, as in production
    return app_module.app.test_client()


def saved():
    records = store.store.get(checkout_log.PREFIX) or {}
    return [records[key] for key in sorted(records)]


def paypal_works(monkeypatch):
    created = {}

    def call(method, path, request_id=None, **kwargs):
        if (method, path) == ("POST", "/v1/billing/subscriptions"):
            created.update(kwargs["json"])
            return {"id": SID, "links": [{"rel": "approve", "href":
                    "https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=BA-1"}]}
        return {"id": SID, "plan_id": "P-PLAN", "custom_id": created["custom_id"], "status": "APPROVAL_PENDING",
                "subscriber": {"email_address": "payer@example.com", "name": {"given_name": "Payer"}}}
    monkeypatch.setattr(paypal, "_call", call)


def raises(error):
    def call(*args, **kwargs):
        raise error
    return call


@pytest.mark.parametrize("method", ["paypal", "card"])
def test_subscription_record_names_the_button_and_the_checkout(client, monkeypatch, method):
    paypal_works(monkeypatch)
    response = client.post(SUBSCRIBE, json={"plan": "monthly", "consent": True, "method": method}, headers=MYOSINT)
    assert response.status_code == 200 and response.get_json()["id"] == SID
    assert "resumed" not in response.get_json()
    (event,) = saved()
    assert event == {"at": NOW * 1000, "uid": UID, "site": "myosintapp.com", "plan": "monthly", "provider": "paypal",
                     "method": method, "outcome": "created", "source": "server", "reference": SID}
    (key,) = store.store.keys(checkout_log.PREFIX)
    assert key.startswith("20261223T115101_")  # India time, so the database lists a day together


@pytest.mark.parametrize("body", [{}, {"method": "bitcoin"}, {"method": ["card"]}, {"method": "<script>"}])
def test_a_missing_or_unknown_button_never_blocks_checkout(client, monkeypatch, body):
    paypal_works(monkeypatch)
    response = client.post(SUBSCRIBE, json={"plan": "monthly", "consent": True, **body}, headers=MYRECON)
    assert response.status_code == 200
    assert saved()[0]["method"] == "unknown"


def test_return_and_second_button_are_recorded_on_the_same_checkout(client, monkeypatch):
    paypal_works(monkeypatch)
    start = {"plan": "monthly", "consent": True}
    client.post(SUBSCRIBE, json={**start, "method": "paypal"}, headers=MYRECON)
    for _ in range(3):  # the page polls; one record is enough
        assert client.get(SUBSCRIBE, headers=MYRECON).get_json()["subscription"]["status"] == "approval_pending"
    client.post(SUBSCRIBE, json={**start, "method": "card"}, headers=MYRECON)
    events = sorted((event["outcome"], event["method"], event["reference"]) for event in saved())
    assert events == [("created", "paypal", SID), ("resumed", "card", SID), ("returned_unapproved", "unknown", SID)]


def iso(seconds):
    return datetime.fromtimestamp(seconds, timezone.utc).isoformat()


def test_an_approved_trial_is_recorded_once_and_a_renewal_is_not_a_new_sale(client, monkeypatch):
    paypal_works(monkeypatch)
    client.post(SUBSCRIBE, json={"plan": "monthly", "consent": True, "method": "card"}, headers=MYOSINT)
    client.get(SUBSCRIBE, headers=MYOSINT)  # PayPal can still answer "pending" just after approval
    pending = paypal._call("GET", "/x")
    active = {**pending, "status": "ACTIVE", "start_time": iso(NOW),
              "billing_info": {"next_billing_time": iso(NOW + 3 * 86400)}}
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: active)
    # PayPal's notice arrives without a website, so the site comes from the checkout.
    notice = {"event_type": "BILLING.SUBSCRIPTION.ACTIVATED", "resource": {"id": SID}}
    for _ in range(2):
        assert sub.webhook("paypal", notice)["subscription"]["active"]
    client.get(SUBSCRIBE, headers=MYOSINT)
    outcomes = [(event["outcome"], event["site"], event["reference"]) for event in saved()]
    assert sorted(outcomes) == [("approved", "myosintapp.com", SID), ("created", "myosintapp.com", SID),
                                ("returned_unapproved", "myosintapp.com", SID)]

    later = NOW + 3 * 86400
    monkeypatch.setattr(sub.time, "time", lambda: later)
    monkeypatch.setattr(plans, "_now_ms", lambda: later * 1000)
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: {**active, "billing_info": {
        "last_payment": {"time": iso(later), "amount": {"currency_code": "USD", "value": "3.99"}},
        "next_billing_time": iso(later + 30 * 86400)}})
    renewed = sub.webhook("paypal", {"event_type": "PAYMENT.SALE.COMPLETED", "resource": {"billing_agreement_id": SID}})
    assert renewed["subscription"]["period"].startswith("paid:")
    assert [event["outcome"] for event in saved()].count("approved") == 1


def test_a_write_conflict_does_not_invent_a_second_approval(client, monkeypatch):
    paypal_works(monkeypatch)
    client.post(SUBSCRIBE, json={"plan": "monthly", "consent": True}, headers=MYRECON)
    active = {**paypal._call("GET", "/x"), "status": "ACTIVE", "start_time": iso(NOW)}
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: active)
    real, runs = store.store.transaction, []

    def conflicting(path, fn):
        if path == "web/users/" + UID:
            # First attempt is thrown away: another request has already saved the trial.
            fn(store.store.get(path))
            runs.append(real(path, fn))
        return real(path, fn)
    monkeypatch.setattr(store.store, "transaction", conflicting)
    sub.sync("paypal", SID, UID)
    assert runs and "approved" not in [event["outcome"] for event in saved()]


def test_a_paid_pass_is_recorded_once_from_the_page_and_the_notice(client, monkeypatch):
    link = "https://www.sandbox.paypal.com/checkoutnow?token=" + ORDER
    order = {}

    def call(method, path, request_id=None, **kwargs):
        if (method, path) == ("POST", "/v2/checkout/orders"):
            order.update(kwargs["json"])
            return {"id": ORDER, "links": [{"rel": "payer-action", "href": link}]}
        unit = {**order["purchase_units"][0], "payments": {"captures": [
            {"id": "CAP", "status": "COMPLETED", "final_capture": True, "amount": order["purchase_units"][0]["amount"]}]}}
        return {"id": ORDER, "intent": "CAPTURE", "status": "COMPLETED", "purchase_units": [unit]}
    monkeypatch.setattr(paypal, "_call", call)
    client.post("/api/billing/pass", json={"plan": "pass_week", "provider": "paypal"}, headers=MYOSINT)
    paypal.settle(ORDER, capture=True)  # PayPal's notice, before the buyer is back
    assert client.post("/api/billing/paypal/capture", json={"order_id": ORDER}, headers=MYOSINT).get_json()["applied"]
    assert sorted((e["outcome"], e["site"], e["plan"], e["reference"]) for e in saved()) == [
        ("approved", "myosintapp.com", "pass_week", ORDER), ("created", "myosintapp.com", "pass_week", ORDER)]


def test_a_paid_razorpay_pass_is_recorded_once(client, monkeypatch):
    paid = {"status": "paid", "amount_paid": plans.PASSES["pass_week"]["razorpay"],
            "notes": {"uid": UID, "plan": "pass_week", "site": "myrecon.xyz"}}
    monkeypatch.setattr(razorpay, "fetch_order", lambda order: paid)
    monkeypatch.setattr(razorpay, "webhook_signature_ok", lambda *a: True)
    monkeypatch.setattr(razorpay, "payment_signature_ok", lambda *a: True)
    notice = {"event": "order.paid", "payload": {"order": {"entity": {"id": "order_123"}}}}
    assert client.post("/api/billing/webhook", json=notice).status_code == 200
    assert client.post("/api/billing/verify", json={"razorpay_order_id": "order_123", "razorpay_payment_id": "pay_1",
                                                    "razorpay_signature": "s"}).get_json()["applied"]
    (event,) = saved()
    assert (event["outcome"], event["site"], event["reference"]) == ("approved", "myrecon.xyz", "order_123")


def test_status_checks_without_an_open_checkout_write_nothing(client, monkeypatch):
    assert client.get(SUBSCRIBE).status_code == 200
    for provider, status in (("razorpay", "pending"), ("paypal", "active"), ("paypal", "suspended"), ("paypal", "expired")):
        checkout_log.returned(UID, {"id": "x", "provider": provider, "status": status, "plan": "monthly"})
    checkout_log.returned(UID, None)
    assert saved() == []


def test_refusals_carry_our_own_reason(client, monkeypatch):
    monkeypatch.setattr(sub, "enabled", lambda *a: False)
    assert client.post(SUBSCRIBE, json={"plan": "monthly", "consent": True, "method": "paypal"}).status_code == 400
    assert client.post(SUBSCRIBE, json={"plan": "monthly"}).status_code == 400
    assert client.post(SUBSCRIBE, json={"plan": "free money", "consent": True}).status_code == 400
    assert client.post(SUBSCRIBE, json=["monthly"]).status_code == 400
    events = saved()
    assert [event["outcome"] for event in events] == ["rejected"] * 4
    assert {event["plan"] for event in events} == {"monthly", "unknown"}
    assert "free money" not in json.dumps(events)
    assert "This subscription checkout is temporarily unavailable." in {event["reason"] for event in events}


class Reply:
    def __init__(self, status, body):
        self.status_code, self.body = status, body

    def json(self):
        if isinstance(self.body, Exception):
            raise self.body
        return self.body


def test_paypal_failure_keeps_its_code_and_none_of_its_text(client, monkeypatch, caplog):
    def request(method, url, **kwargs):
        if url.endswith("/oauth2/token"):
            return Reply(200, {"access_token": "token"})
        return Reply(422, {"name": "UNPROCESSABLE_ENTITY", "message": "payer@example.com was refused",
                           "debug_id": "f1a2b3c4d5e6f", "details": [
                               {"issue": "SUBSCRIPTION_CANNOT_BE_CREATED", "description": "Payer said no"}]})
    monkeypatch.setattr(paypal.requests, "request", request)
    response = client.post(SUBSCRIBE, json={"plan": "monthly", "consent": True, "method": "card"}, headers=MYOSINT)
    assert response.status_code == 502
    (event,) = saved()
    assert set(event) == KEYS | {"status", "reason", "debug_id"}
    assert (event["outcome"], event["status"], event["reason"], event["debug_id"]) == (
        "provider_error", 422, "SUBSCRIPTION_CANNOT_BE_CREATED", "f1a2b3c4d5e6f")
    for text in (json.dumps(event), caplog.text, response.get_data(as_text=True)):
        assert "payer@example.com" not in text and "Payer said no" not in text
    assert "SUBSCRIPTION_CANNOT_BE_CREATED" in caplog.text and UID not in caplog.text

    # The reservation it leaves behind explains the refusal of the next attempt.
    client.post(SUBSCRIBE, json={"plan": "monthly", "consent": True, "method": "paypal"}, headers=MYOSINT)
    assert sorted(event["outcome"] for event in saved()) == ["provider_error", "rejected"]


@pytest.mark.parametrize("body", [ValueError("not json"), ["list"], {}, {"details": ["text"]}, {"details": "text"},
                                  {"name": "a sentence from PayPal", "debug_id": "<b>"}, {"name": 5}])
def test_an_unreadable_paypal_error_is_still_a_paypal_error(monkeypatch, body):
    monkeypatch.setattr(paypal.requests, "request", lambda *a, **k: Reply(500, body))
    with pytest.raises(paypal.PayPalError) as caught:
        paypal._request("GET", "/x")
    assert str(caught.value) == "PayPal request failed. Please try again."
    assert (caught.value.status, caught.value.reason, caught.value.debug_id) == (500, None, None)


def test_timeouts_and_razorpay_errors_say_what_happened(monkeypatch):
    monkeypatch.setattr(requests, "request", raises(requests.ReadTimeout("secret url")))
    with pytest.raises(paypal.PayPalError) as caught:
        paypal._request("GET", "/x")
    assert caught.value.reason == "ReadTimeout" and "secret" not in str(caught.value)
    with pytest.raises(razorpay.RazorpayError) as caught:
        razorpay._call("GET", "/x")
    assert caught.value.reason == "ReadTimeout"
    monkeypatch.setattr(requests, "request", lambda *a, **k: Reply(400, {"error": {
        "code": "BAD_REQUEST_ERROR", "description": "The id provided does not exist"}}))
    with pytest.raises(razorpay.RazorpayError) as caught:
        razorpay._call("GET", "/x")
    assert (caught.value.status, caught.value.reason) == (400, "BAD_REQUEST_ERROR")


def test_unexpected_failures_are_recorded_and_still_fail(client, monkeypatch):
    monkeypatch.setattr(sub, "checkout", raises(KeyError("private detail")))
    assert client.post(SUBSCRIBE, json={"plan": "inr_monthly", "consent": True, "method": "card"}).status_code == 500
    monkeypatch.setattr(paypal, "pass_checkout", raises(KeyError("private detail")))
    assert client.post("/api/billing/pass", json={"plan": "pass_week", "provider": "paypal"}).status_code == 500
    events = saved()
    assert sorted((e["plan"], e["method"], e["outcome"], e["reason"]) for e in events) == [
        ("inr_monthly", "razorpay", "server_error", "KeyError"), ("pass_week", "paypal", "server_error", "KeyError")]


def test_one_time_passes_are_recorded_with_their_order(client, monkeypatch):
    link = "https://www.sandbox.paypal.com/checkoutnow?token=" + ORDER
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: {"id": ORDER, "links": [{"rel": "payer-action", "href": link}]})
    monkeypatch.setattr(razorpay, "_call", lambda *a, **k: {"id": "order_123"})
    for provider in ("paypal", "razorpay"):
        assert client.post("/api/billing/pass", json={"plan": "pass_week", "provider": provider},
                           headers=MYRECON).status_code == 200
    monkeypatch.setattr(paypal, "_call", raises(paypal.PayPalError("down")))
    assert client.post("/api/billing/pass", json={"plan": "pass_year", "provider": "paypal"}).status_code == 502
    monkeypatch.setattr(plans, "check_pass_purchase", raises(ValueError("Your Pro access is active.")))
    client.post("/api/billing/pass", json={"plan": "pass_month", "provider": "paypal"})
    monkeypatch.setattr(sub, "enabled", lambda *a: False)
    assert client.post("/api/billing/pass", json={"plan": "pass_month", "provider": "razorpay"}).status_code == 503
    assert sorted(((e["outcome"], e["plan"], e["method"], e.get("reference")) for e in saved()), key=str) == sorted([
        ("created", "pass_week", "paypal", ORDER), ("created", "pass_week", "razorpay", "order_123"),
        ("provider_error", "pass_year", "paypal", None), ("rejected", "pass_month", "paypal", None),
        ("rejected", "pass_month", "razorpay", None)], key=str)


def test_a_failed_payment_confirmation_is_recorded_once(client, monkeypatch):
    monkeypatch.setattr(paypal, "settle", raises(paypal.PayPalError("down")))
    for _ in range(2):
        assert client.post("/api/billing/paypal/capture", json={"order_id": ORDER}).status_code == 502
    assert [event["outcome"] for event in saved()] == ["confirm_error"]
    monkeypatch.setattr(sub, "current", raises(paypal.PayPalError("down")))
    for _ in range(2):
        assert client.get(SUBSCRIBE).status_code == 502
    assert sorted(event["outcome"] for event in saved()) == ["confirm_error", "status_error"]


def test_browser_reports_are_strict_signed_in_and_never_from_myosint(client, monkeypatch):
    good = {"plan": "monthly", "method": "card", "outcome": "dismissed"}
    assert client.post(OUTCOME, json=good, headers=MYOSINT).status_code == 403
    assert client.post(OUTCOME, json=good).status_code == 403
    for bad in ({}, [good], {**good, "outcome": "paid"}, {**good, "outcome": "created"}, {**good, "method": "cash"},
                {**good, "plan": "x"}, {**good, "plan": None}, {**good, "uid": "someone-else"},
                {**good, "reference": SID}, {**good, "message": "text"}):
        assert client.post(OUTCOME, json=bad, headers=MYRECON).status_code in (400, 422), bad
    assert saved() == []
    for _ in range(3):
        assert client.post(OUTCOME, json=good, headers=MYRECON).status_code == 204
    (event,) = saved()
    assert set(event) == KEYS and (event["uid"], event["source"], event["method"]) == (UID, "browser", "card")
    assert not store.store.get("web/users/" + UID)  # a report can never change access

    monkeypatch.setattr(config, "DEV_TEST_ACCOUNT", False)
    assert client.post(OUTCOME, json=good, headers=MYRECON).status_code == 401


def test_browser_reports_cannot_use_up_the_checkout_allowance(client, monkeypatch):
    checked = []
    allow = type("Limiter", (), {"check": lambda self, ip: checked.append("reports") or (True, 0)})()
    deny = type("Limiter", (), {"check": lambda self, ip: checked.append("checkout") or (True, 0)})()
    monkeypatch.setattr(config, "RATE_LIMIT_ENABLED", True)
    monkeypatch.setattr(app_module, "_trial_event_limiter", allow)
    monkeypatch.setattr(app_module, "_limiter", deny)
    client.post(OUTCOME, json={}, headers=MYRECON)
    assert checked == ["reports"]


def test_a_broken_record_store_never_breaks_a_checkout(client, monkeypatch, caplog):
    paypal_works(monkeypatch)
    real = store.store.set

    def failing(path, value):
        if path.startswith(checkout_log.PREFIX):
            raise requests.ConnectionError("database down")
        return real(path, value)
    monkeypatch.setattr(store.store, "set", failing)
    monkeypatch.setattr(store.store, "keys", raises(requests.ConnectionError("database down")))
    body = {"plan": "monthly", "consent": True, "method": "paypal"}
    assert client.post(SUBSCRIBE, json=body).get_json()["id"] == SID
    assert client.get(SUBSCRIBE).status_code == 200
    assert "not saved" in caplog.text and "database down" not in caplog.text
    monkeypatch.setattr(paypal, "site_host", raises(RuntimeError("no site")))
    checkout_log.record(UID, "created", plan="monthly")  # must not raise


def test_production_writes_happen_off_the_request(monkeypatch):
    started = []

    class Thread:
        def __init__(self, target, **options):
            self.target, self.options = target, options

        def start(self):
            started.append(self)
    memory = store.store
    monkeypatch.setattr(memory, "backend", "rtdb", raising=False)
    monkeypatch.setattr(checkout_log.threading, "Thread", Thread)
    checkout_log.record(UID, "created", plan="monthly")
    assert saved() == [] and started[0].options["daemon"] is True
    started[0].target()
    assert len(saved()) == 1


def test_no_customer_details_reach_a_record(client, monkeypatch):
    paypal_works(monkeypatch)
    monkeypatch.setattr(app_module, "_signed_in_user",
                        lambda: {"sub": UID, "email": "buyer@example.com", "name": "Buyer"})
    client.post(SUBSCRIBE, json={"plan": "monthly", "consent": True, "method": "card", "card": "4111", "email": "a@b.c"},
                headers={**MYRECON, "User-Agent": "Private Browser", "X-Forwarded-For": "8.8.8.8"})
    client.get(SUBSCRIBE, headers=MYRECON)
    text = json.dumps(saved())
    assert len(saved()) == 2
    assert store.store.get("web/subscriptions/" + sub._namespace("paypal") + "/" + SID)["email"] == "buyer@example.com"
    for private in ("@", "4111", "Payer", "Buyer", "Private Browser", "8.8.8.8", "ba_token"):
        assert private not in text


def test_records_are_removed_after_the_period_the_privacy_policy_states(monkeypatch):
    india = timezone(timedelta(hours=5, minutes=30))

    def day(back):
        return f"{datetime.fromtimestamp(NOW, india) - timedelta(days=back):%Y%m%d}"
    old, last, recent = day(91) + "T235959_aaaaaa", day(90) + "T000000_bbbbbb", day(1) + "_cccccccccccc"
    for key in (old, last, recent, day(400) + "_dddddddddddd", "not-a-record"):
        store.store.set(f"{checkout_log.PREFIX}/{key}", {"outcome": "created"})
    checkout_log.record(UID, "created", plan="monthly")
    keys = store.store.keys(checkout_log.PREFIX)
    assert {last, recent, "not-a-record"} < set(keys) and len(keys) == 4
    monkeypatch.setattr(store.store, "keys", lambda path: pytest.fail("Pruned twice in one day"))
    checkout_log.record(UID, "created", plan="monthly")

    page = (checkout_log.__file__.replace("\\", "/").rsplit("/backend/", 1)[0] + "/frontend/privacy.html")
    policy = open(page, encoding="utf-8").read()
    assert f"<strong>Checkout records:</strong> {checkout_log.RETENTION_DAYS} days." in policy
