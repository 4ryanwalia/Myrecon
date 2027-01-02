"""One-time Pro passes: paid once, never renewed, unlimited until they end."""
import hashlib
import hmac

import pytest

import app as app_module
import config
from core import paypal, plans, razorpay, store

NOW = 1797336000000
DAY = 86_400_000
UID = "dev-test-user"
ORDER = "5O190127TN364715T"
PAY_URL = "https://www.sandbox.paypal.com/checkoutnow?token=" + ORDER


@pytest.fixture(autouse=True)
def setup(monkeypatch):
    mem = store._MemoryStore()
    monkeypatch.setattr(store, "store", mem)
    monkeypatch.setattr(plans, "store", mem)
    monkeypatch.setattr(store, "persistent", lambda: True)
    monkeypatch.setattr(plans, "_now_ms", lambda: NOW)
    for name, value in {"DEV_TEST_ACCOUNT": True, "RATE_LIMIT_ENABLED": False, "PAYPAL_CLIENT_ID": "client",
                        "PAYPAL_CLIENT_SECRET": "secret", "PAYPAL_WEBHOOK_ID": "webhook", "PAYPAL_ENV": "sandbox",
                        "RAZORPAY_KEY_ID": "rzp_test_key", "RAZORPAY_KEY_SECRET": "secret",
                        "RAZORPAY_WEBHOOK_SECRET": "hook"}.items():
        monkeypatch.setattr(config, name, value)


def client():
    return app_module.app.test_client()


def paypal_fake(monkeypatch, status="COMPLETED", amount=None):
    """PayPal that remembers the created order and reports it back."""
    state = {}

    def call(method, path, request_id=None, **kwargs):
        if (method, path) == ("POST", "/v2/checkout/orders"):
            state["order"] = kwargs["json"]
            return {"id": ORDER, "links": [{"rel": "payer-action", "href": PAY_URL}]}
        if method == "POST" and path.endswith("/capture"):
            state["captured"] = state.get("captured", 0) + 1
            return {}
        unit = dict(state["order"]["purchase_units"][0])
        if amount:
            unit["amount"] = {**unit["amount"], "value": amount}
        done = state.get("captured") or status == "COMPLETED"
        if done:
            unit["payments"] = {"captures": [{"id": "CAP", "status": "COMPLETED", "final_capture": True,
                                              "amount": unit["amount"]}]}
        return {"id": ORDER, "intent": "CAPTURE", "status": "COMPLETED" if done else status,
                "purchase_units": [unit]}
    monkeypatch.setattr(paypal, "_call", call)
    return state


def test_offer_is_public_with_both_providers():
    passes = client().get("/api/plans").get_json()["passes"]
    assert [(p["id"], p["provider"], p["currency"], p["amount"], p["days"]) for p in passes] == [
        ("pass_week", "paypal", "USD", 199, 7),
        ("pass_month", "paypal", "USD", 399, 30), ("pass_year", "paypal", "USD", 2299, 365),
        ("pass_week", "razorpay", "INR", 14900, 7), ("pass_month", "razorpay", "INR", 39900, 30), ("pass_year", "razorpay", "INR", 229900, 365)]
    assert all(p["enabled"] for p in passes)


@pytest.mark.parametrize("plan_id,price,days", [("pass_week", "1.99", 7), ("pass_month", "3.99", 30), ("pass_year", "22.99", 365)])
def test_paypal_pass_asks_for_the_card_page_and_grants_the_paid_days(monkeypatch, plan_id, price, days):
    state = paypal_fake(monkeypatch, status="APPROVED")
    started = client().post("/api/billing/pass", json={"plan": plan_id, "provider": "paypal"},
                            headers={"Origin": "https://www.myosintapp.com"}).get_json()
    assert started["url"] == PAY_URL and started["order_id"] == ORDER
    unit = state["order"]["purchase_units"][0]
    context = state["order"]["payment_source"]["paypal"]["experience_context"]
    assert unit["amount"] == {"currency_code": "USD", "value": price}
    assert context["landing_page"] == "GUEST_CHECKOUT"
    assert context["return_url"] == "https://www.myosintapp.com/pricing?pass=return"
    assert not plans.get_account(UID)["standard_scans_unlimited"]  # opening checkout grants nothing

    result = client().post("/api/billing/paypal/capture", json={"order_id": ORDER}).get_json()
    assert result["applied"] and result["account"]["pass_until"] == NOW + days * DAY
    assert result["account"]["plan"] == "pass" and result["account"]["extended_scans_unlimited"]
    # The webhook and a reloaded return page cannot add the days again.
    assert client().post("/api/billing/paypal/capture", json={"order_id": ORDER}).get_json()["applied"]
    assert state["captured"] == 1 and plans.get_account(UID)["pass_until"] == NOW + days * DAY


def test_a_different_amount_never_grants_a_pass(monkeypatch):
    paypal_fake(monkeypatch, amount="0.01")
    client().post("/api/billing/pass", json={"plan": "pass_year", "provider": "paypal"})
    assert not client().post("/api/billing/paypal/capture", json={"order_id": ORDER}).get_json()["applied"]
    assert not plans.get_account(UID)["standard_scans_unlimited"]


def razorpay_order(plan_id, paid):
    return {"id": "order_PASS1", "status": "paid", "amount_paid": paid, "notes": {"uid": UID, "plan": plan_id}}


def test_myosint_inr_offers_and_weekly_settlement(monkeypatch):
    headers = {"Origin": "https://www.myosintapp.com"}
    data = client().get("/api/plans", headers=headers).get_json()
    assert [p["amount"] for p in data["subscriptions"]] == [399, 2299, 29900, 229900]
    assert [p["amount"] for p in data["passes"]] == [199, 399, 2299, 9900, 39900, 229900]
    made = {}
    monkeypatch.setattr(razorpay, "create_order", lambda amount, receipt, notes: made.update(
        amount=amount, notes=notes) or {"id": "order_PASS1"})
    result = client().post("/api/billing/pass", headers=headers,
                           json={"plan": "pass_week", "provider": "razorpay"}).get_json()
    assert made["amount"] == result["amount"] == 9900
    assert made["notes"]["site"] == "myosintapp.com"
    order = {**razorpay_order("pass_week", 9900), "notes": made["notes"]}
    monkeypatch.setattr(razorpay, "fetch_order", lambda order_id: order)
    body = {"razorpay_order_id": "order_PASS1", "razorpay_payment_id": "pay_1",
            "razorpay_signature": hmac.new(b"secret", b"order_PASS1|pay_1", hashlib.sha256).hexdigest()}
    assert client().post("/api/billing/verify", json=body).get_json()["applied"]
    assert plans.get_account(UID)["pass_until"] == NOW + 7 * DAY
    assert plans.pass_amount("pass_week", "razorpay", "myrecon.xyz") == 14900


def test_razorpay_pass_is_priced_by_the_server_and_applied_once(monkeypatch):
    made = {}
    monkeypatch.setattr(razorpay, "create_order", lambda amount, receipt, notes: made.update(
        amount=amount, receipt=receipt, notes=notes) or {"id": "order_PASS1"})
    started = client().post("/api/billing/pass", json={"plan": "pass_month", "provider": "razorpay", "amount": 1}).get_json()
    assert started["amount"] == 39900 and made["notes"] == {"uid": UID, "plan": "pass_month", "site": "unknown"}
    assert len(made["receipt"]) <= 40
    monkeypatch.setattr(razorpay, "fetch_order", lambda order_id: razorpay_order("pass_month", 39900))
    body = {"razorpay_order_id": "order_PASS1", "razorpay_payment_id": "pay_1",
            "razorpay_signature": hmac.new(b"secret", b"order_PASS1|pay_1", hashlib.sha256).hexdigest()}
    for _ in range(2):
        assert client().post("/api/billing/verify", json=body).get_json()["applied"]
    assert plans.get_account(UID)["pass_until"] == NOW + 30 * DAY


def test_razorpay_underpayment_is_refused(monkeypatch):
    monkeypatch.setattr(razorpay, "fetch_order", lambda order_id: razorpay_order("pass_year", 39900))
    body = {"razorpay_order_id": "order_PASS1", "razorpay_payment_id": "pay_1",
            "razorpay_signature": hmac.new(b"secret", b"order_PASS1|pay_1", hashlib.sha256).hexdigest()}
    assert not client().post("/api/billing/verify", json=body).get_json()["applied"]


def test_pass_is_unlimited_then_ends_without_renewing(monkeypatch):
    plans.grant_pass(UID, "pass_month", "order_A")
    assert all(plans.consume_extended_scan(UID) is None for _ in range(50))
    assert plans.consume_standard_scan(UID) is None and plans.get_account(UID)["deep_search_enabled"]
    monkeypatch.setattr(plans, "_now_ms", lambda: NOW + 30 * DAY)
    account = plans.get_account(UID)
    assert account["tier"] == "free" and account["pass_until"] is None and not account["extended_scans_unlimited"]
    with pytest.raises(plans.NoAllowance):
        plans.consume_extended_scan(UID)
    assert account["trial_eligible"]  # a pass does not use up the free trial


def test_buying_early_adds_days_and_keeps_old_credits():
    plans.grant_pass(UID, "extended", "order_old_pack")
    plans.grant_pass(UID, "pass_month", "order_A")
    plans.grant_pass(UID, "pass_year", "order_B")
    account = plans.get_account(UID)
    assert account["pass_until"] == NOW + 395 * DAY
    plans.consume_extended_scan(UID)
    assert plans.get_account(UID)["extended_pack_scans_left"] == 10


def test_pass_after_cancelling_starts_when_the_paid_period_ends():
    until = NOW + 10 * DAY
    store.store.set("web/users/" + UID, {"subscription": {"id": "I-X", "status": "cancelled", "until": until}})
    plans.check_pass_purchase(UID)
    plans.grant_pass(UID, "pass_month", "order_A")
    assert plans.get_account(UID)["pass_until"] == until + 30 * DAY


@pytest.mark.parametrize("status", ["active", "authenticated"])
def test_renewing_subscriber_is_not_charged_for_a_pass_too(monkeypatch, status):
    store.store.set("web/users/" + UID, {"subscription": {"id": "I-X", "status": status, "until": NOW + DAY}})
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: pytest.fail("must not open a PayPal order"))
    response = client().post("/api/billing/pass", json={"plan": "pass_month", "provider": "paypal"})
    assert response.status_code == 422 and "renews automatically" in response.get_json()["error"]


@pytest.mark.parametrize("body", [{}, {"plan": "extended", "provider": "paypal"}, {"plan": "pass_month", "provider": "x"}])
def test_unknown_pass_is_refused(body):
    assert client().post("/api/billing/pass", json=body).status_code == 422


def test_pass_needs_a_signed_in_account(monkeypatch):
    monkeypatch.setattr(config, "DEV_TEST_ACCOUNT", False)
    assert client().post("/api/billing/pass", json={"plan": "pass_month", "provider": "paypal"}).status_code == 401
