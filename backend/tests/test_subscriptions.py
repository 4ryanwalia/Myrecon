"""Recurring billing lifecycle and separation from legacy/BMC credits."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from datetime import datetime, timezone

import time
import pytest
import config
import app as app_module
from core import subscriptions as sub, paypal, razorpay, plans, store

NOW = 1794432000
SID = "I-TEST12345678"
UID = "dev-test-user"


def iso(seconds):
    return datetime.fromtimestamp(seconds, timezone.utc).isoformat()


@pytest.fixture(autouse=True)
def setup(monkeypatch):
    mem = store._MemoryStore()
    monkeypatch.setattr(store, "store", mem)
    monkeypatch.setattr(plans, "store", mem)
    monkeypatch.setattr(store, "persistent", lambda: True)
    monkeypatch.setattr(sub.time, "time", lambda: NOW)
    monkeypatch.setattr(plans, "_now_ms", lambda: NOW * 1000)
    monkeypatch.setattr(config, "DEV_TEST_ACCOUNT", True)
    monkeypatch.setattr(config, "RATE_LIMIT_ENABLED", False)
    for name, value in {"PAYPAL_CLIENT_ID": "client", "PAYPAL_CLIENT_SECRET": "secret", "PAYPAL_WEBHOOK_ID": "webhook",
                        "PAYPAL_ENV": "sandbox", "RAZORPAY_KEY_ID": "rzp_test_key", "RAZORPAY_KEY_SECRET": "secret",
                        "RAZORPAY_WEBHOOK_SECRET": "hook"}.items():
        monkeypatch.setattr(config, name, value)
    monkeypatch.setattr(config, "BILLING_PLAN_IDS", {
        "monthly_399_trial_3d": "P-MONTHLY-TRIAL", "monthly_399_paid": "P-MONTHLY-PAID",
        "yearly_2299_trial_3d": "P-YEARLY-TRIAL", "yearly_2299_paid": "P-YEARLY-PAID",
        "inr_monthly_39900": "plan_basic"})


def seed(provider="paypal", plan="monthly", trial=True):
    sid = SID if provider == "paypal" else "sub_TEST123456"
    record = {"id": sid, "provider": provider, "plan": plan, "trial": trial, "status": "pending",
              "binding": "binding", "until": 0, "trial_until": (NOW + 3 * 86400) * 1000}
    store.store.set(sub._user(UID), {"subscription": record})
    store.store.set(sub._path(provider, sid), {**record, "uid": UID, "provider_plan": "provider-plan"})
    return sid


def remote(status="ACTIVE", paid=False, amount="3.99"):
    return {"id": SID, "plan_id": "provider-plan", "custom_id": "binding", "status": status,
            "start_time": iso(NOW), "billing_info": {
                "last_payment": {"time": iso(NOW), "amount": {"currency_code": "USD", "value": amount}} if paid else {},
                "next_billing_time": iso(NOW + (30 if paid else 3) * 86400)}}


def test_catalog_and_fail_closed_without_configuration(monkeypatch):
    assert [o["amount"] for o in sub.offers()] == [399, 2299, 39900, 229900]
    assert all(o["extended_scans_unlimited"] for o in sub.offers())
    assert [o["provider"] for o in sub.offers()] == ["paypal", "paypal", "razorpay", "razorpay"]
    assert all(o["trial_days"] == 3 for o in sub.offers())
    monkeypatch.setattr(config, "PAYPAL_WEBHOOK_ID", "")
    assert not sub.enabled("paypal")
    monkeypatch.setattr(config, "RAZORPAY_WEBHOOK_SECRET", "")
    assert not sub.enabled("razorpay")


def test_trial_requires_provider_authorization_then_expires(monkeypatch):
    seed()
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: remote("APPROVAL_PENDING"))
    assert not sub.sync("paypal", SID, UID)["active"]
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: remote())
    assert sub.sync("paypal", SID, UID)["scans_left"] == 3
    assert plans.get_account(UID)["standard_scans_unlimited"]
    assert plans.get_account(UID)["extended_pack_scans_left"] == 0
    monkeypatch.setattr(plans, "_now_ms", lambda: (NOW + 3 * 86400) * 1000)
    assert not plans.get_account(UID)["standard_scans_unlimited"]


@pytest.mark.parametrize("plan,amount,credits", [("monthly", "3.99", 10), ("yearly", "19.99", 120)])
def test_paid_period_and_concurrent_duplicates(monkeypatch, plan, amount, credits):
    seed(plan=plan)
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: remote(paid=True, amount=amount))
    with ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(lambda _: sub.sync("paypal", SID, UID), range(12)))
    account = plans.get_account(UID)
    assert account["subscription_scans_left"] == credits and account["extended_scans_unlimited"]
    # Unlimited: scanning far past the old allowance never spends or refuses.
    assert [plans.consume_extended_scan(UID) for _ in range(credits + 5)] == [None] * (credits + 5)
    assert plans.get_account(UID)["subscription_scans_left"] == credits


def test_wrong_amount_never_grants_paid_period(monkeypatch):
    seed(trial=False)
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: remote(paid=True, amount="0.01"))
    assert not sub.sync("paypal", SID, UID)["active"]


@pytest.mark.parametrize("field,value", [("id", "I-OTHER123456"), ("plan_id", "wrong"), ("custom_id", "other")])
def test_remote_must_match_our_binding(monkeypatch, field, value):
    seed()
    obj = remote(); obj[field] = value
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: obj)
    with pytest.raises(ValueError): sub.sync("paypal", SID, UID)


def test_ownership_checked_before_provider_call(monkeypatch):
    seed()
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: pytest.fail("Must not fetch another account"))
    with pytest.raises(ValueError): sub.sync("paypal", SID, "other")


def test_cancel_keeps_confirmed_trial_and_cannot_reactivate(monkeypatch):
    seed()
    calls = []
    def provider(method, path, **kwargs):
        calls.append((method, path))
        return remote() if method == "GET" else {}
    monkeypatch.setattr(paypal, "_call", provider)
    client = app_module.app.test_client()
    stale = client.post("/api/billing/subscriptions/cancel", json={"subscription_id": "I-PREVIOUS"})
    assert stale.status_code == 400
    assert all(method != "POST" for method, _ in calls)
    response = client.post("/api/billing/subscriptions/cancel", json={"subscription_id": SID})
    assert response.status_code == 200
    assert sub.cancel(UID)["status"] == "cancelled"
    assert calls[-1][1].endswith("/cancel")
    assert plans.get_account(UID)["subscription_scans_left"] == 3
    assert sub.sync("paypal", SID, UID)["status"] == "cancelled"
    assert store.store.get(sub._user(UID))["basic_trial_used"] == SID


def test_bmc_pack_survives_subscription_expiry(monkeypatch):
    seed()
    plans.grant_pass(UID, "extended", "bmc:purchase")
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: remote())
    sub.sync("paypal", SID, UID)
    assert plans.consume_extended_scan(UID) is None  # the pack is untouched while Pro is active
    monkeypatch.setattr(plans, "_now_ms", lambda: (NOW + 4 * 86400) * 1000)
    account = plans.get_account(UID)
    assert account["standard_scans_unlimited"] and account["extended_scans_left"] == 10


def test_renewal_resets_not_stacks_and_old_refund_cannot_add_credits(monkeypatch):
    seed()
    obj = remote(paid=True)
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: obj)
    sub.sync("paypal", SID, UID)
    source = "subscription:" + SID + ":paid:" + str(NOW * 1000)  # a scan charged before Pro became unlimited
    obj["billing_info"]["last_payment"]["time"] = iso(NOW + 30 * 86400)
    obj["billing_info"]["next_billing_time"] = iso(NOW + 61 * 86400)
    sub.sync("paypal", SID, UID)
    plans.refund_full_scan(UID, source)
    assert plans.get_account(UID)["subscription_scans_left"] == 10


def test_razorpay_authenticated_trial_and_paid_period(monkeypatch):
    sid = seed("razorpay", "inr_monthly")
    obj = {"id": sid, "plan_id": "provider-plan", "notes": {"binding": "binding"}, "status": "created", "paid_count": 0}
    monkeypatch.setattr(razorpay, "_call", lambda *a, **k: obj)
    assert not sub.sync("razorpay", sid, UID)["active"]
    obj["status"] = "authenticated"
    assert sub.sync("razorpay", sid, UID)["scans_left"] == 3
    obj.update(status="active", paid_count=1, current_start=NOW + 3 * 86400, current_end=NOW + 33 * 86400)
    assert sub.sync("razorpay", sid, UID)["scans_left"] == 10


def test_checkout_consent_auth_and_retired_orders(monkeypatch):
    client = app_module.app.test_client()
    assert client.post("/api/billing/subscriptions", json={"plan": "monthly"}).status_code == 400
    assert client.post("/api/billing/order", json={"plan": "extended"}).status_code == 410
    assert client.post("/api/billing/paypal/order", json={"plan": "extended"}).status_code == 410
    monkeypatch.setattr(config, "DEV_TEST_ACCOUNT", False)
    assert client.post("/api/billing/subscriptions/cancel", json={}).status_code == 401


def test_paypal_sdk_client_id_only_on_authenticated_subscription_status(monkeypatch):
    client = app_module.app.test_client()
    path = "/api/billing/subscriptions"
    monkeypatch.setattr(config, "PAYPAL_CLIENT_ID", "sdk-public-app-id")
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: pytest.fail("Unexpected PayPal request"))
    response = client.get(path)
    assert response.status_code == 200
    assert response.cache_control.no_store
    assert response.get_json() == {"status": "ok", "subscription": None, "paypal_client_id": "sdk-public-app-id"}
    assert "sdk-public-app-id" not in client.get("/api/plans").get_data(as_text=True)

    monkeypatch.setattr(sub, "checkout", lambda *a, **k: {"id": SID, "provider": "paypal"})
    created = client.post(path, json={"plan": "monthly", "consent": True})
    assert created.get_json() == {"status": "ok", "id": SID, "provider": "paypal"}

    monkeypatch.setattr(config, "PAYPAL_ENV", "live")
    monkeypatch.setattr(config, "DEV_TEST_ACCOUNT", False)
    assert sub.enabled("paypal")
    guest = client.get(path)
    assert guest.status_code == 401
    assert "sdk-public-app-id" not in guest.get_data(as_text=True)


def test_subscription_status_omits_sdk_client_id_when_paypal_disabled(monkeypatch):
    monkeypatch.setattr(config, "PAYPAL_CLIENT_SECRET", "")
    response = app_module.app.test_client().get("/api/billing/subscriptions")
    assert response.status_code == 200
    assert response.cache_control.no_store
    assert response.get_json() == {"status": "ok", "subscription": None}


def test_checkout_server_owns_plan_and_prevents_duplicate(monkeypatch):
    monkeypatch.setattr(sub, "_plan", lambda *a: "server-plan")
    calls = []
    def provider(method, path, **kwargs):
        if method == "GET":  # the second checkout re-reads the first: approved meanwhile
            intent = store.store.get(sub._path("paypal", SID))
            return {"id": SID, "plan_id": "server-plan", "custom_id": intent["binding"], "status": "ACTIVE"}
        calls.append(kwargs["json"])
        return {"id": SID, "links": [{"rel": "approve", "href": "https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=x"}]}
    monkeypatch.setattr(paypal, "_call", provider)
    result = sub.checkout(UID, "yearly")
    assert result["amount"] == 2299 and result["trial"] and result["trial_days"] == 3
    assert store.store.get(sub._path("paypal", SID))["amount"] == 2299
    assert calls[0]["plan_id"] == "server-plan"
    with pytest.raises(ValueError): sub.checkout(UID, "monthly")
    assert len(calls) == 1


def test_repeat_trial_in_another_subscription_is_rejected(monkeypatch):
    seed()
    store.store.transaction(sub._user(UID), lambda cur: {**cur, "basic_trial_used": "I-PRIOR123456"})
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: remote())
    assert not sub.sync("paypal", SID, UID)["active"]


def test_no_sandbox_sales_or_in_memory_production(monkeypatch):
    monkeypatch.setattr(config, "DEV_TEST_ACCOUNT", False)
    assert not sub.enabled("paypal") and not sub.enabled("razorpay")
    monkeypatch.setattr(config, "PAYPAL_ENV", "live")
    monkeypatch.setattr(config, "RAZORPAY_KEY_ID", "rzp_live_test")
    monkeypatch.setattr(store, "persistent", lambda: False)
    assert not sub.enabled("paypal") and not sub.enabled("razorpay")

@pytest.mark.parametrize('provider,plan', [('paypal','monthly'),('paypal','yearly'),('razorpay','inr_monthly')])
def test_cancelled_trial_expires_at_exact_deadline(monkeypatch,provider,plan):
    sid=seed(provider,plan)
    obj=remote() if provider=='paypal' else {'id':sid,'plan_id':'provider-plan','notes':{'binding':'binding'},'status':'authenticated','paid_count':0}
    module=paypal if provider=='paypal' else razorpay
    monkeypatch.setattr(module,'_call',lambda method,*a,**k: obj if method=='GET' else {})
    assert sub.cancel(UID)['status']=='cancelled'
    deadline=plans.get_account(UID)['subscription_until']
    monkeypatch.setattr(plans,'_now_ms',lambda:deadline-1)
    assert plans.get_account(UID)['subscription_scans_left']==3
    monkeypatch.setattr(plans,'_now_ms',lambda:deadline)
    assert plans.get_account(UID)['subscription_scans_left']==0
    assert not plans.get_account(UID)['standard_scans_unlimited']


def test_razorpay_renewal_failure_and_retry_do_not_stack(monkeypatch):
    sid=seed('razorpay','inr_monthly')
    obj={'id':sid,'plan_id':'provider-plan','notes':{'binding':'binding'},'status':'active','paid_count':1,'current_start':NOW,'current_end':NOW+30*86400}
    monkeypatch.setattr(razorpay,'_call',lambda *a,**k:obj)
    sub.sync('razorpay',sid,UID)
    plans.consume_extended_scan(UID)
    sub.sync('razorpay',sid,UID)
    assert plans.get_account(UID)['subscription_scans_left']==10
    obj.update(status='halted')
    sub.sync('razorpay',sid,UID)
    assert not plans.get_account(UID)['standard_scans_unlimited']

@pytest.mark.parametrize('provider,plan', [('paypal','monthly'),('razorpay','inr_monthly')])
def test_interrupted_checkout_resumes_same_subscription(monkeypatch,provider,plan):
    sid=seed(provider,plan)
    store.store.transaction(sub._path(provider,sid),lambda cur:{**cur,'amount':sub.CATALOG[plan]['amount']})
    obj=remote('APPROVAL_PENDING') if provider=='paypal' else {'id':sid,'plan_id':'provider-plan','notes':{'binding':'binding'},'status':'created','paid_count':0}
    module=paypal if provider=='paypal' else razorpay
    def provider_call(method,*args,**kwargs):
        assert method=='GET'
        return obj
    monkeypatch.setattr(module,'_call',provider_call)
    result=sub.checkout(UID,plan)
    assert result['id']==sid
    assert result['trial'] is True
    assert plans.get_account(UID)['extended_scans_left']==0


def test_unapproved_paypal_checkout_has_clear_cancellation_message(monkeypatch):
    seed()
    monkeypatch.setattr(paypal,'_call',lambda method,*a,**k:remote('APPROVAL_PENDING'))
    with pytest.raises(ValueError,match='no recurring payment is authorized'):
        sub.cancel(UID)

def test_other_provider_pending_checkout_rejected_before_provider_requests(monkeypatch):
    seed(provider="razorpay", plan="inr_monthly")
    def unexpected(*args, **kwargs):
        pytest.fail("Conflicting checkout must not contact a payment provider")
    monkeypatch.setattr(sub, "_plan", unexpected)
    monkeypatch.setattr(paypal, "_call", unexpected)
    monkeypatch.setattr(razorpay, "_call", unexpected)
    with pytest.raises(ValueError, match="pending checkout"):
        sub.checkout(UID, "monthly")


def _razorpay_fake(remote_status="created", cancel_ok=True, sid="sub_TEST123456"):
    """Fake Razorpay API: tracks calls, supports plan provisioning and cancel."""
    state = {"status": remote_status, "calls": [], "plans": {}, "subs": {}}
    def call(method, path, **kwargs):
        state["calls"].append((method, path, kwargs.get("json")))
        if method == "POST" and path == "/plans":
            plan_id = "plan_YEARLY" + str(len(state["plans"]))
            state["plans"][plan_id] = {"id": plan_id, **kwargs["json"]}
            return state["plans"][plan_id]
        if method == "GET" and path.startswith("/plans/"):
            return state["plans"][path.split("/")[-1]]
        if method == "POST" and path.endswith("/cancel"):
            if not cancel_ok:
                raise razorpay.RazorpayError("HTTP 400 cannot cancel")
            state["status"] = "cancelled"
            return {}
        if method == "POST" and path == "/subscriptions":
            new = "sub_NEWYEARLY" + str(len(state["subs"]))
            state["subs"][new] = kwargs["json"]
            return {"id": new}
        if method == "GET" and path == "/subscriptions/" + sid:
            return {"id": sid, "plan_id": "provider-plan", "notes": {"binding": "binding"},
                    "status": state["status"], "paid_count": 0}
        raise AssertionError("unexpected Razorpay call " + method + " " + path)
    return state, call


def test_razorpay_yearly_offer_is_enabled_and_provisions_verified_plan(monkeypatch):
    offer = next(o for o in sub.offers() if o["id"] == "inr_yearly")
    assert offer["enabled"] and offer["provider"] == "razorpay" and offer["interval"] == "YEAR"
    state, call = _razorpay_fake()
    monkeypatch.setattr(razorpay, "_call", call)
    result = sub.checkout(UID, "inr_yearly")
    assert result["provider"] == "razorpay" and result["amount"] == 229900 and result["trial"]
    created_plan = next(j for m, p, j in state["calls"] if p == "/plans")
    assert created_plan["period"] == "yearly" and created_plan["interval"] == 1
    assert created_plan["item"] == {"name": "MyRecon Pro yearly", "amount": 229900, "currency": "INR"}
    payload = next(iter(state["subs"].values()))
    assert payload["total_count"] == 10 and payload["start_at"] == NOW + 3 * 86400
    # The provisioned plan is cached; a second account reuses it.
    store.store.set(sub._user(UID), {})
    sub.checkout(UID, "inr_yearly")
    assert sum(1 for m, p, j in state["calls"] if p == "/plans") == 1


def test_razorpay_yearly_rejects_mismatched_configured_plan(monkeypatch):
    monkeypatch.setattr(config, "BILLING_PLAN_IDS", {"inr_yearly_229900": "plan_WRONG"})
    monkeypatch.setattr(razorpay, "_call", lambda method, path, **k: {
        "id": "plan_WRONG", "period": "yearly", "interval": 1, "item": {"amount": 29900, "currency": "INR"}})
    with pytest.raises(ValueError, match="does not match"):
        sub.checkout(UID, "inr_yearly")


def test_razorpay_yearly_paid_period_grants_year_of_credits(monkeypatch):
    sid = seed("razorpay", "inr_yearly")
    obj = {"id": sid, "plan_id": "provider-plan", "notes": {"binding": "binding"}, "status": "active",
           "paid_count": 1, "current_start": NOW, "current_end": NOW + 365 * 86400}
    monkeypatch.setattr(razorpay, "_call", lambda *a, **k: obj)
    result = sub.sync("razorpay", sid, UID)
    assert result["scans_left"] == 120 and result["until"] == (NOW + 365 * 86400) * 1000


@pytest.mark.parametrize("target", ["monthly", "yearly", "inr_yearly"])
def test_unauthorized_razorpay_checkout_is_closed_before_switching(monkeypatch, target):
    seed("razorpay", "inr_monthly")
    store.store.transaction(sub._user(UID), lambda cur: {**cur, "subscription": {**cur["subscription"], "status": "created"}})
    state, call = _razorpay_fake()
    monkeypatch.setattr(razorpay, "_call", call)
    paypal_calls = []
    def paypal_call(method, path, **kwargs):
        paypal_calls.append(path)
        return {"id": "I-NEWSUB123456", "links": [{"rel": "approve", "href": "https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=x"}]}
    monkeypatch.setattr(paypal, "_call", paypal_call)
    monkeypatch.setattr(sub, "_plan", lambda provider, key, trial: "server-plan")
    result = sub.checkout(UID, target)
    assert ("POST", "/subscriptions/sub_TEST123456/cancel", {"cancel_at_cycle_end": False}) in state["calls"]
    assert result["provider"] == sub.provider_for(target) and result["id"] != "sub_TEST123456"
    record = store.store.get(sub._user(UID))["subscription"]
    assert record["plan"] == target and record["status"] == "pending"


@pytest.mark.parametrize("remote_status", ["authenticated", "active", "pending"])
def test_authorized_razorpay_subscription_is_never_replaced(monkeypatch, remote_status):
    seed("razorpay", "inr_monthly")
    store.store.transaction(sub._user(UID), lambda cur: {**cur, "subscription": {**cur["subscription"], "status": "created"}})
    state, call = _razorpay_fake(remote_status)
    monkeypatch.setattr(razorpay, "_call", call)
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: pytest.fail("must not create a PayPal subscription"))
    monkeypatch.setattr(sub, "_plan", lambda *a: pytest.fail("must not prepare a new plan"))
    with pytest.raises(ValueError, match="pending checkout"):
        sub.checkout(UID, "monthly")
    assert not any(p.endswith("/cancel") for m, p, j in state["calls"])


def test_failed_close_of_unauthorized_checkout_blocks_new_subscription(monkeypatch):
    seed("razorpay", "inr_monthly")
    store.store.transaction(sub._user(UID), lambda cur: {**cur, "subscription": {**cur["subscription"], "status": "created"}})
    state, call = _razorpay_fake(cancel_ok=False)
    monkeypatch.setattr(razorpay, "_call", call)
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: pytest.fail("must not create a PayPal subscription"))
    monkeypatch.setattr(sub, "_plan", lambda *a: pytest.fail("must not prepare a new plan"))
    with pytest.raises(ValueError, match="could not be closed"):
        sub.checkout(UID, "monthly")
    assert store.store.get(sub._user(UID))["subscription"]["id"] == "sub_TEST123456"


def test_pending_paypal_approval_without_a_trial_is_never_replaced(monkeypatch):
    # Approving a checkout without a trial charges at once, so it must stay the only one.
    seed(trial=False)
    store.store.transaction(sub._user(UID), lambda cur: {**cur, "basic_trial_used": "I-PRIOR123456"})
    store.store.transaction(sub._user(UID), lambda cur: {**cur, "subscription": {**cur["subscription"], "status": "approval_pending"}})
    # PayPal is only read (is it still awaiting approval?), never written to.
    reads = []
    def paypal_read(method, path, **kwargs):
        assert method == "GET", "must not change anything at PayPal"
        reads.append(path)
        return remote("APPROVAL_PENDING")
    monkeypatch.setattr(paypal, "_call", paypal_read)
    monkeypatch.setattr(razorpay, "_call", lambda *a, **k: pytest.fail("must not contact Razorpay"))
    monkeypatch.setattr(sub, "_plan", lambda *a: pytest.fail("must not prepare a new plan"))
    with pytest.raises(ValueError, match="pending checkout"):
        sub.checkout(UID, "inr_yearly")
    assert reads == ["/v1/billing/subscriptions/" + SID]


def test_same_razorpay_plan_resumes_instead_of_closing(monkeypatch):
    seed("razorpay", "inr_yearly")
    store.store.transaction(sub._user(UID), lambda cur: {**cur, "subscription": {**cur["subscription"], "status": "created"}})
    store.store.transaction(sub._path("razorpay", "sub_TEST123456"), lambda cur: {**cur, "amount": 229900})
    state, call = _razorpay_fake()
    monkeypatch.setattr(razorpay, "_call", call)
    assert sub.checkout(UID, "inr_yearly")["id"] == "sub_TEST123456"
    assert [m for m, p, j in state["calls"]] == ["GET"]


def _deleted_at_paypal(*args, **kwargs):
    raise paypal.PayPalNotFound("PayPal could not find that record.")


def test_abandoned_paypal_checkout_is_closed_not_stuck(monkeypatch):
    # PayPal deletes a subscription the buyer never approved and then answers
    # 404. That must close the checkout, not fail every later request.
    seed()
    monkeypatch.setattr(paypal, "_call", _deleted_at_paypal)
    status = sub.current(UID)
    assert status["status"] == "expired" and not status["active"] and status["trial_eligible"]
    assert store.store.get(sub._path("paypal", SID))["status"] == "expired"
    assert sub.current(UID)["status"] == "expired"  # terminal: no further PayPal call
    assert sub.cancel(UID)["status"] == "expired"


def test_abandoned_paypal_checkout_allows_a_new_trial(monkeypatch):
    seed()
    calls = []

    def fake(method, path, request_id=None, **kwargs):
        calls.append((method, path))
        if path == "/v1/billing/subscriptions/" + SID:
            raise paypal.PayPalNotFound("gone")
        if path.startswith("/v1/billing/plans/"):
            plan_id = path.rsplit("/", 1)[1]
            return {"id": plan_id, "status": "ACTIVE", "billing_cycles": [
                {"tenure_type": "TRIAL", "total_cycles": 1, "frequency": {"interval_unit": "DAY", "interval_count": 3},
                 "pricing_scheme": {"fixed_price": {"value": "0", "currency_code": "USD"}}},
                {"tenure_type": "REGULAR", "total_cycles": 0, "frequency": {"interval_unit": "YEAR", "interval_count": 1},
                 "pricing_scheme": {"fixed_price": {"value": "22.99", "currency_code": "USD"}}}]}
        if path == "/v1/billing/subscriptions":
            return {"id": "I-NEWSUB123456", "links": [{"rel": "approve", "href": "https://www.sandbox.paypal.com/webapps/billing/x"}]}
        raise AssertionError(path)
    monkeypatch.setattr(paypal, "_call", fake)
    # Another plan: previously "You already have a subscription or pending checkout".
    started = sub.checkout(UID, "yearly")
    assert started["id"] == "I-NEWSUB123456" and started["trial"] is True
    assert store.store.get(sub._user(UID))["subscription"]["id"] == "I-NEWSUB123456"


def test_paypal_404_never_closes_an_approved_subscription(monkeypatch):
    seed()
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: remote())
    assert sub.sync("paypal", SID, UID)["status"] == "active"
    monkeypatch.setattr(paypal, "_call", _deleted_at_paypal)
    with pytest.raises(paypal.PayPalNotFound):
        sub.current(UID)
    assert store.store.get(sub._user(UID))["subscription"]["status"] == "active"


def test_paypal_outage_does_not_close_a_pending_checkout(monkeypatch):
    seed()
    def down(*a, **k):
        raise paypal.PayPalError("PayPal is unavailable. Please try again.")
    monkeypatch.setattr(paypal, "_call", down)
    with pytest.raises(paypal.PayPalError):
        sub.current(UID)
    assert store.store.get(sub._user(UID))["subscription"]["status"] == "pending"



def test_running_seven_day_trials_keep_seven_days(monkeypatch):
    # Sold as 7 days before trials went back to 3: it still runs 7.
    seed()
    store.store.transaction(sub._path("paypal", SID), lambda cur: {**cur, "trial_days": 7})
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: remote())
    assert sub.sync("paypal", SID, UID)["trial_until"] == (NOW + 7 * 86400) * 1000
    monkeypatch.setattr(plans, "_now_ms", lambda: (NOW + 5 * 86400) * 1000)
    assert plans.get_account(UID)["standard_scans_unlimited"]
    monkeypatch.setattr(plans, "_now_ms", lambda: (NOW + 7 * 86400) * 1000)
    assert not plans.get_account(UID)["standard_scans_unlimited"]


def test_trial_started_before_the_change_still_ends_after_three_days(monkeypatch):
    seed()  # intent without trial_days, like every checkout made before 7-day trials
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: remote())
    assert sub.sync("paypal", SID, UID)["trial_until"] == (NOW + 3 * 86400) * 1000


def test_checkout_records_its_terms_and_uses_the_current_plan(monkeypatch):
    seen = {}
    def fake_plan(provider, key, trial):
        seen["plan"] = sub.configured_plan(provider, key, trial)
        return seen["plan"]
    monkeypatch.setattr(sub, "_plan", fake_plan)
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: {"id": SID, "links": [
        {"rel": "approve", "href": "https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=x"}]})
    sub.checkout(UID, "monthly")
    assert seen["plan"] == "P-MONTHLY-TRIAL"
    intent = store.store.get(sub._path("paypal", SID))
    assert intent["trial_days"] == 3 and intent["amount"] == 399


@pytest.mark.parametrize("origin,site", [("https://www.myosintapp.com", "myosintapp.com"),
                                         ("https://www.myrecon.xyz", "myrecon.xyz"),
                                         ("https://evil.example", "unknown")])
def test_checkout_remembers_which_site_it_started_on(monkeypatch, origin, site):
    monkeypatch.setattr(sub, "_plan", lambda *a: "P-MONTHLY-TRIAL")
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: {"id": SID, "links": [
        {"rel": "approve", "href": "https://www.sandbox.paypal.com/approve"}]})
    with app_module.create_app().test_request_context(headers={"Origin": origin}):
        sub.checkout(UID, "monthly")
    record = store.store.get(sub._user(UID))["subscription"]
    assert record["site"] == site == store.store.get(sub._path("paypal", SID))["site"]
    assert "site" not in sub.public({"subscription": record})


def test_plans_stored_for_older_prices_are_never_reused(monkeypatch):
    monkeypatch.setattr(config, "BILLING_PLAN_IDS", {})
    monkeypatch.setattr(sub, "_namespace", lambda provider: "paypal_d7fbb5238d8421f1")
    # The live catalog still lists the $19.99 plans existing subscribers use.
    assert sub.configured_plan("paypal", "yearly", True) == "" == sub.configured_plan("paypal", "yearly", False)
    assert sub.configured_plan("paypal", "monthly", True) == "P-62R21121HL344921HNL2O3BQ"
    monkeypatch.setattr(sub, "_namespace", lambda provider: "razorpay_759726da3fe155cc")
    assert sub.configured_plan("razorpay", "inr_monthly", True) == ""
    # Nor is a plan cached by an earlier release.
    for name in ("v1_yearly_paid", "v1_inr_yearly_paid", "v1_yearly_trial_7d"):
        store.store.set("web/subscription_plans/razorpay_759726da3fe155cc/" + name, {"id": "OLD"})
    monkeypatch.setattr(razorpay, "_call", lambda *a, **k: {"id": "plan_NEW"})
    assert sub.provision_plan("razorpay", "inr_yearly", True) == "plan_NEW"


def test_missing_paypal_plan_is_created_at_the_advertised_price_then_verified(monkeypatch):
    monkeypatch.setattr(config, "BILLING_PLAN_IDS", {})
    made = {}
    def api(method, path, request_id=None, **kwargs):
        if path == "/v1/catalogs/products": return {"id": "PROD"}
        if (method, path) == ("POST", "/v1/billing/plans"):
            made[request_id] = {"id": "P-" + request_id, **kwargs["json"]}
            return made[request_id]
        return next(plan for plan in made.values() if path.endswith(plan["id"]))
    monkeypatch.setattr(paypal, "_call", api)
    plan_id = sub._plan("paypal", "yearly", True)
    assert list(made) == ["basic-v2-yearly_2299_trial_3d"]
    cycles = made["basic-v2-yearly_2299_trial_3d"]["billing_cycles"]
    assert cycles[0]["frequency"] == {"interval_unit": "DAY", "interval_count": 3}
    assert cycles[1]["pricing_scheme"]["fixed_price"]["value"] == "22.99"
    assert sub._plan("paypal", "yearly", True) == plan_id and len(made) == 1


# ── Subscribers from before the 2026-12-15 price change ──

@pytest.mark.parametrize("trial", [True, False])
def test_existing_yearly_subscriber_renews_at_the_old_price(monkeypatch, trial):
    seed(plan="yearly", trial=trial)  # an intent with no stored amount
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: remote(paid=True, amount="19.99"))
    result = sub.sync("paypal", SID, UID)
    assert result["active"] and result["period"].startswith("paid:")
    assert plans.get_account(UID)["extended_scans_unlimited"]


def test_new_yearly_subscriber_must_pay_the_new_price(monkeypatch):
    seed(plan="yearly", trial=False)
    store.store.transaction(sub._path("paypal", SID), lambda cur: {**cur, "amount": 2299})
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: remote(paid=True, amount="19.99"))
    assert not sub.sync("paypal", SID, UID)["active"]
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: remote(paid=True, amount="22.99"))
    assert sub.sync("paypal", SID, UID)["active"]


def test_unfinished_razorpay_checkout_at_the_old_price_is_replaced(monkeypatch):
    seed("razorpay", "inr_monthly")  # created at Rs 299, never authorized
    state, call = _razorpay_fake()
    monkeypatch.setattr(razorpay, "_call", call)
    monkeypatch.setattr(sub, "_plan", lambda *a: "server-plan")
    result = sub.checkout(UID, "inr_monthly")
    assert result["id"] != "sub_TEST123456" and result["amount"] == 39900
    assert any(path.endswith("/cancel") for _, path, _ in state["calls"])


def test_unfinished_paypal_checkout_keeps_the_terms_it_was_made_with(monkeypatch):
    seed(plan="yearly")
    store.store.transaction(sub._path("paypal", SID), lambda cur: {**cur, "trial_days": 7})
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: remote("APPROVAL_PENDING"))
    result = sub.checkout(UID, "yearly")
    assert result["id"] == SID and result["amount"] == 1999 and result["trial_days"] == 7


def test_subscription_is_refused_while_a_pass_is_active(monkeypatch):
    plans.grant_pass(UID, "pass_month", "paypal:sandbox:ORDER")
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: pytest.fail("must not contact PayPal"))
    with pytest.raises(ValueError, match="one-time Pro pass"):
        sub.checkout(UID, "monthly")


# ── A declined first charge must not trap the customer ─────────────
# PayPal keeps such a subscription ACTIVE while it retries for days, so the
# account has no access and, before 2026-12-18, could not buy Pro either way.

def declined(monkeypatch, calls=None, until_days=-2):
    """A finished trial whose first charge PayPal could not collect."""
    seed()
    store.store.transaction(sub._user(UID), lambda cur: {**cur, "basic_trial_used": SID, "subscription": {
        **cur["subscription"], "status": "active", "period": "trial", "until": (NOW + until_days * 86400) * 1000}})

    def call(method, path, **kwargs):
        if calls is not None:
            calls.append((method, path))
        if method == "GET" and "/billing/subscriptions/" in path:
            return {**remote(), "start_time": iso(NOW - 5 * 86400)}
        if method == "POST" and path.endswith("/cancel"):
            return {}
        if method == "POST" and path == "/v2/checkout/orders":
            return {"id": "5O190127TN364715T", "links": [{"rel": "payer-action",
                    "href": "https://www.sandbox.paypal.com/checkoutnow?token=5O190127TN364715T"}]}
        pytest.fail(f"unexpected {method} {path}")
    monkeypatch.setattr(paypal, "_call", call)


def buy_pass(**extra):
    return app_module.app.test_client().post(
        "/api/billing/pass", json={"plan": "pass_month", "provider": "paypal", **extra})


def test_declined_customer_is_marked_overdue_and_can_buy_a_pass(monkeypatch):
    calls = []
    declined(monkeypatch, calls)
    assert sub.current(UID)["overdue"] is True and sub.current(UID)["active"] is False
    response = buy_pass(replace_overdue=True)
    assert response.status_code == 200, response.get_json()
    # The unpaid subscription is closed before the order exists, so PayPal's
    # next retry can never charge this person on top of the pass.
    posts = [path for method, path in calls if method == "POST"]
    assert posts == [f"/v1/billing/subscriptions/{SID}/cancel", "/v2/checkout/orders"]
    assert store.store.get(sub._user(UID))["subscription"]["status"] == "cancelled"


def test_overdue_subscription_is_never_closed_without_the_customers_word(monkeypatch):
    calls = []
    declined(monkeypatch, calls)
    response = buy_pass()
    assert response.status_code == 422 and "did not go through" in response.get_json()["error"]
    assert not [c for c in calls if c[0] == "POST"]


def test_running_subscription_is_not_overdue_and_still_blocks_a_pass(monkeypatch):
    calls = []
    declined(monkeypatch, calls, until_days=2)
    monkeypatch.setattr(sub, "current", lambda uid: sub.public(store.store.get(sub._user(uid))))
    assert sub.current(UID)["overdue"] is False
    response = buy_pass(replace_overdue=True)
    assert response.status_code == 422 and "renews automatically" in response.get_json()["error"]
    assert not calls


def test_charge_that_succeeds_at_the_last_moment_keeps_the_subscription(monkeypatch):
    """The stored record says overdue, but PayPal has just been paid."""
    declined(monkeypatch)
    calls = []
    monkeypatch.setattr(paypal, "_call", lambda method, path, **k: calls.append(method) or remote(paid=True))
    response = buy_pass(replace_overdue=True)
    assert response.status_code == 422 and calls == ["GET"]
    assert plans.get_account(UID)["standard_scans_unlimited"]


def test_failed_cancellation_creates_no_order(monkeypatch):
    declined(monkeypatch)
    inner = paypal._call

    def call(method, path, **kwargs):
        if path.endswith("/cancel"):
            raise paypal.PayPalError("down")
        assert path != "/v2/checkout/orders", "must not take money while the old charge can still succeed"
        return inner(method, path, **kwargs)
    monkeypatch.setattr(paypal, "_call", call)
    assert buy_pass(replace_overdue=True).status_code == 502


def test_a_charge_still_being_collected_is_not_called_declined(monkeypatch):
    """PayPal charges up to ~14 hours after the period ends."""
    assert not plans.overdue({"id": SID, "period": "trial", "status": "active", "until": (NOW - 20 * 3600) * 1000})
    assert plans.overdue({"id": SID, "period": "trial", "status": "active", "until": (NOW - 25 * 3600) * 1000})
    # Razorpay calls a failed charge it is still retrying "pending", then "halted".
    for status in ("pending", "halted"):
        assert plans.overdue({"id": "sub_1", "provider": "razorpay", "period": "trial", "status": status,
                              "until": (NOW - 2 * 86400) * 1000})
    assert not plans.overdue({"id": "sub_1", "provider": "razorpay", "status": "pending", "until": 0})
    # Never approved, or already ended: there is no unpaid bill.
    assert not plans.overdue({"id": SID, "status": "approval_pending", "until": 0})
    assert not plans.overdue({"id": SID, "period": "trial", "status": "cancelled", "until": (NOW - 9 * 86400) * 1000})

# ── Failed payments are tried again, and only a payment gives access ──

@pytest.mark.parametrize("key", ["monthly", "yearly"])
def test_new_paypal_subscriptions_use_the_plan_without_changing_it(monkeypatch, key):
    sent = []

    def call(method, path, **kwargs):
        sent.append((method, path, kwargs.get("json")))
        return {"id": SID, "links": [{"rel": "approve", "href": "https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=BA-1"}]}
    monkeypatch.setattr(paypal, "_call", call)
    monkeypatch.setattr(sub, "_plan", lambda *a: "server-plan")
    sub.checkout(UID, key)
    [(method, path, body)] = sent
    assert (method, path) == ("POST", "/v1/billing/subscriptions")
    assert body["plan_id"] == "server-plan"
    assert "plan" not in body


def _after_trial(monkeypatch, days):
    """The trial ran, then its first charge failed; `days` have passed since it started."""
    seed()
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: remote())
    assert sub.sync("paypal", SID, UID)["active"]
    later = NOW + days * 86400
    monkeypatch.setattr(sub.time, "time", lambda: later)
    monkeypatch.setattr(plans, "_now_ms", lambda: later * 1000)
    return later


def _paypal_says(monkeypatch, status, next_billing, paid_at=None):
    info = {"next_billing_time": iso(next_billing), "outstanding_balance": {"currency_code": "USD", "value": "3.99"}}
    if paid_at:
        info["last_payment"] = {"time": iso(paid_at), "amount": {"currency_code": "USD", "value": "3.99"}}
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: {**remote(status), "billing_info": info})


def test_an_unpaid_month_gives_no_access_until_the_next_try_succeeds(monkeypatch):
    now = _after_trial(monkeypatch, 13)
    second_month = NOW + 33 * 86400
    # Three tries failed. PayPal keeps the subscription active for the next month.
    _paypal_says(monkeypatch, "ACTIVE", second_month)
    waiting = sub.sync("paypal", SID, UID)
    assert not waiting["active"] and waiting["overdue"]
    assert not plans.get_account(UID)["standard_scans_unlimited"]
    # The next month's charge goes through.
    now = second_month + 3600
    monkeypatch.setattr(sub.time, "time", lambda: now)
    monkeypatch.setattr(plans, "_now_ms", lambda: now * 1000)
    _paypal_says(monkeypatch, "ACTIVE", second_month + 30 * 86400, paid_at=second_month)
    paid = sub.sync("paypal", SID, UID)
    assert paid["active"] and not paid["overdue"]
    assert plans.get_account(UID)["standard_scans_unlimited"]


def test_a_failed_renewal_does_not_extend_the_last_paid_month(monkeypatch):
    now = _after_trial(monkeypatch, 36)
    _paypal_says(monkeypatch, "ACTIVE", NOW + 63 * 86400, paid_at=NOW + 3 * 86400)
    late = sub.sync("paypal", SID, UID)
    assert not late["active"]
    assert not plans.get_account(UID)["standard_scans_unlimited"]


def test_a_balance_collected_while_paypal_still_shows_it_paused_gives_its_month(monkeypatch):
    now = _after_trial(monkeypatch, 13)
    _paypal_says(monkeypatch, "SUSPENDED", NOW + 33 * 86400)
    assert not sub.sync("paypal", SID, UID)["active"]
    _paypal_says(monkeypatch, "SUSPENDED", NOW + 33 * 86400, paid_at=now)
    paid = sub.sync("paypal", SID, UID)
    assert paid["active"] and not paid["overdue"] and paid["status"] == "suspended"
    assert plans.get_account(UID)["standard_scans_unlimited"]
    # It ends on its own, and a refund ends it at once.
    monkeypatch.setattr(paypal, "_call", lambda *a, **k: {**remote("SUSPENDED"), "billing_info": {
        "last_payment": {"time": iso(now), "amount": {"currency_code": "USD", "value": "3.99"}}}})
    sub.webhook("paypal", {"event_type": "PAYMENT.SALE.REFUNDED", "resource": {"billing_agreement_id": SID}})
    assert not sub.sync("paypal", SID, UID)["active"]


# ---- Leaving an unapproved PayPal trial for another plan -----------------

NEW = "I-NEWSUB123456"


def _switching(monkeypatch, old="APPROVAL_PENDING", new="APPROVAL_PENDING", cancel_fails=False, create_fails=False):
    """Fake PayPal holding the old monthly and the new checkout. Returns its state."""
    state = {"old": old, "new": new, "cancelled": [], "created": 0, "cancel_fails": cancel_fails}

    def call(method, path, request_id=None, **kwargs):
        if method == "POST" and path == "/v1/billing/subscriptions":
            if create_fails:
                raise paypal.PayPalError("down")
            state["created"] += 1
            state["binding"] = kwargs["json"]["custom_id"]
            return {"id": NEW, "links": [{"rel": "approve", "href": "https://www.sandbox.paypal.com/approve-new"}]}
        sid = path.split("/")[4]
        which = "old" if sid == SID else "new"
        if path.endswith("/cancel"):
            if state["cancel_fails"]:
                raise paypal.PayPalError("down")
            state["cancelled"].append(sid)
            state[which] = "CANCELLED"
            return {}
        assert method == "GET", path
        if state[which] == "DELETED":
            raise paypal.PayPalNotFound("gone")
        if which == "old":
            return remote(state["old"])
        return {**remote(state["new"]), "id": NEW, "plan_id": "server-plan", "custom_id": state["binding"]}
    monkeypatch.setattr(paypal, "_call", call)
    monkeypatch.setattr(sub, "_plan", lambda *a: "server-plan")
    return state


def _record():
    return store.store.get(sub._user(UID))


def _webhook(sid):
    return sub.webhook("paypal", {"event_type": "BILLING.SUBSCRIPTION.ACTIVATED", "resource": {"id": sid}})


def test_unapproved_paypal_trial_can_be_swapped_for_another_plan(monkeypatch):
    seed()
    state = _switching(monkeypatch)
    started = sub.checkout(UID, "yearly")
    assert started["id"] == NEW and started["trial"] and "approve-new" in started["url"]
    record = _record()
    assert record["subscription"]["id"] == NEW and list(record["superseded_checkouts"]) == [SID]
    assert state["cancelled"] == []  # PayPal refuses to cancel an unapproved one
    # The status shown is the new checkout, with its own link.
    shown = sub.current(UID)
    assert shown["id"] == NEW and "approve-new" in shown["approval_url"]


def test_unapproved_paypal_trial_can_be_swapped_for_razorpay(monkeypatch):
    seed()
    state = _switching(monkeypatch)
    monkeypatch.setattr(razorpay, "_call", lambda method, path, **k: {"id": "sub_NEW1234567"})
    assert sub.checkout(UID, "inr_monthly")["provider"] == "razorpay"
    # Approved late anyway: nothing was charged, and it must not renew beside Razorpay.
    state["old"] = "ACTIVE"
    _webhook(SID)
    assert state["cancelled"] == [SID]
    record = _record()
    assert record["subscription"]["id"] == "sub_NEW1234567" and not record.get("superseded_checkouts")
    assert not record.get("basic_trial_used")


def test_left_checkout_approved_first_becomes_the_subscription(monkeypatch):
    seed()
    state = _switching(monkeypatch)
    sub.checkout(UID, "yearly")
    state["old"] = "ACTIVE"
    _webhook(SID)
    record = _record()
    assert record["subscription"]["id"] == SID and record["subscription"]["plan"] == "monthly"
    assert plans.get_account(UID)["standard_scans_unlimited"] and state["cancelled"] == []
    assert list(record["superseded_checkouts"]) == [NEW]
    # Approving the other one as well must not leave two subscriptions.
    state["new"] = "ACTIVE"
    _webhook(NEW)
    assert state["cancelled"] == [NEW]
    assert _record()["subscription"]["id"] == SID and not _record().get("superseded_checkouts")
    assert plans.get_account(UID)["standard_scans_unlimited"]


def test_left_checkout_approved_after_the_new_one_is_cancelled(monkeypatch):
    seed()
    state = _switching(monkeypatch)
    started = []
    monkeypatch.setattr(sub.trial_tracking, "record_trial_started",
                        lambda **k: started.append(k["sid"]) or ({}, False))
    sub.checkout(UID, "yearly")
    state["new"] = "ACTIVE"
    _webhook(NEW)
    state["old"] = "ACTIVE"
    _webhook(SID)
    assert state["cancelled"] == [SID]
    assert _record()["subscription"]["id"] == NEW and _record()["subscription"]["status"] == "active"
    assert started == [NEW]
    _webhook(SID)  # PayPal's own "cancelled" event changes nothing
    assert _record()["subscription"]["status"] == "active" and state["cancelled"] == [SID]


def test_failed_cancel_of_a_left_checkout_is_retried(monkeypatch):
    seed()
    state = _switching(monkeypatch, cancel_fails=True)
    sub.checkout(UID, "yearly")
    state.update(new="ACTIVE", old="ACTIVE")
    _webhook(NEW)
    with pytest.raises(paypal.PayPalError):  # the route answers 502, so PayPal sends it again
        _webhook(SID)
    assert list(_record()["superseded_checkouts"]) == [SID]
    state["cancel_fails"] = False
    assert sub.current(UID)["id"] == NEW  # so does the buyer's next visit
    assert state["cancelled"] == [SID] and not _record().get("superseded_checkouts")


def test_returning_buyer_settles_a_late_approval_without_a_webhook(monkeypatch):
    seed()
    state = _switching(monkeypatch)
    sub.checkout(UID, "yearly")
    state["old"] = "ACTIVE"
    shown = sub.current(UID)
    assert shown["id"] == SID and shown["active"]


def test_left_checkout_deleted_at_paypal_is_forgotten(monkeypatch):
    seed()
    state = _switching(monkeypatch)
    sub.checkout(UID, "yearly")
    state["old"] = "DELETED"
    assert sub.current(UID)["id"] == NEW
    assert not _record().get("superseded_checkouts")


def test_approval_between_refresh_and_reservation_blocks_the_swap(monkeypatch):
    seed()
    state = _switching(monkeypatch)

    def approved_meanwhile(*args):
        state["old"] = "ACTIVE"
        _webhook(SID)
        return "server-plan"
    monkeypatch.setattr(sub, "_plan", approved_meanwhile)
    with pytest.raises(ValueError):
        sub.checkout(UID, "yearly")
    assert state["created"] == 0 and _record()["subscription"]["id"] == SID
    assert plans.get_account(UID)["standard_scans_unlimited"]


def test_failed_new_checkout_gives_the_old_one_back(monkeypatch):
    seed()
    _switching(monkeypatch, create_fails=True)
    with pytest.raises(paypal.PayPalError):
        sub.checkout(UID, "yearly")
    record = _record()
    assert record["subscription"]["id"] == SID and record["subscription"]["status"] == "approval_pending"
    assert not record.get("superseded_checkouts")


def test_left_checkout_does_not_renew_beside_a_paid_pass(monkeypatch):
    seed()
    state = _switching(monkeypatch)
    sub.checkout(UID, "yearly")
    store.store.transaction(sub._user(UID), lambda cur: {**cur, "pass": {"plan": "pass_year", "until": (NOW + 9 * 86400) * 1000}})
    state["old"] = "ACTIVE"
    _webhook(SID)
    assert state["cancelled"] == [SID]


def test_a_paypal_failure_does_not_lock_the_customer_out(monkeypatch):
    _switching(monkeypatch, create_fails=True)
    with pytest.raises(paypal.PayPalError):
        sub.checkout(UID, "monthly")
    assert not (_record() or {}).get("subscription") and sub.current(UID) is None
    state = _switching(monkeypatch)
    started = sub.checkout(UID, "monthly")
    assert started["id"] == NEW and started["trial"] and state["created"] == 1


def test_a_razorpay_failure_still_keeps_its_reservation(monkeypatch):
    monkeypatch.setattr(sub, "enabled", lambda *a: True)
    monkeypatch.setattr(sub, "_plan", lambda *a: "server-plan")

    def down(*args, **kwargs):
        raise razorpay.RazorpayError("down")
    monkeypatch.setattr(razorpay, "_call", down)
    with pytest.raises(razorpay.RazorpayError):
        sub.checkout(UID, "inr_monthly")
    assert _record()["subscription"]["status"] == "creating"


@pytest.mark.parametrize("minutes,released", [(1, False), (11, True)])
def test_a_checkout_lost_in_a_restart_is_released_after_ten_minutes(monkeypatch, minutes, released):
    _switching(monkeypatch)
    store.store.set(sub._user(UID), {"email": "a@b.test", "subscription": {
        "binding": "lost", "provider": "paypal", "plan": "monthly", "status": "creating",
        "created": int(time.time() * 1000) - minutes * 60000, "until": 0, "trial": True}})
    if not released:
        assert sub.current(UID)["status"] == "creating"
        with pytest.raises(ValueError):
            sub.checkout(UID, "monthly")
        return
    assert sub.current(UID) is None and _record()["email"] == "a@b.test"
    assert sub.checkout(UID, "monthly")["id"] == NEW
