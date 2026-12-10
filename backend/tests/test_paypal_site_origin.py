"""PayPal sends a buyer back to the site they started on (myrecon.xyz or myosintapp.com)."""
from flask import Flask

from core import paypal

app = Flask(__name__)


def _site(origin):
    headers = {"Origin": origin} if origin is not None else {}
    with app.test_request_context("/api/billing/paypal/checkout", headers=headers):
        return paypal.site()


def test_new_site_returns_to_new_site():
    assert _site("https://www.myosintapp.com") == ("https://www.myosintapp.com", "MyOSINT")
    assert _site("https://myosintapp.com/") == ("https://www.myosintapp.com", "MyOSINT")


def test_old_site_and_unknown_origins_keep_myrecon():
    assert _site("https://www.myrecon.xyz") == ("https://www.myrecon.xyz", "MyRecon")
    assert _site("https://evil.example") == ("https://www.myrecon.xyz", "MyRecon")
    assert _site("https://www.myosintapp.com.evil.example") == ("https://www.myrecon.xyz", "MyRecon")
    assert _site(None) == ("https://www.myrecon.xyz", "MyRecon")


def test_outside_a_request_keeps_myrecon():
    assert paypal.site() == ("https://www.myrecon.xyz", "MyRecon")
