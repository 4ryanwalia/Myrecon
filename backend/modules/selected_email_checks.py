"""Reviewed email-only validation requests inspired by User Scanner (MIT).

See third-party/user-scanner-LICENSE for MIT attribution. No upstream code is
executed directly. Only explicit responses become evidence; no profile,
ownership or absence is inferred. Provider bodies are discarded.
"""
SERVICES = [
    {"id": "huggingface", "name": "Hugging Face", "domain": "huggingface.co",
     "endpoint": "https://huggingface.co/api/check-user-email"},
    {"id": "hackerrank", "name": "HackerRank", "domain": "hackerrank.com",
     "endpoint": "https://www.hackerrank.com/auth/valid_email"},
    {"id": "wix", "name": "Wix", "domain": "wix.com",
     "endpoint": "https://users.wix.com/wix-users/v1/userAccountsByEmail",
     "headers": {"Accept": "application/json, text/plain, */*",
                 "x-wix-client-artifact-id": "login-react-app",
                 "Origin": "https://users.wix.com",
                 "Referer": "https://users.wix.com/signin/signup"}},
    {"id": "mewe", "name": "MeWe", "domain": "mewe.com",
     "endpoint": "https://mewe.com/api/v2/auth/check/user/email",
     "headers": {"Accept": "application/json, text/plain, */*",
                 "Origin": "https://mewe.com",
                 "Referer": "https://mewe.com/register"}},
    {"id": "medal", "name": "Medal", "domain": "medal.tv",
     "endpoint": "https://medal.tv/api/users/email"},
    {"id": "nba", "name": "NBA", "domain": "nba.com",
     "endpoint": "https://identity.nba.com/api/v1/profile/registrationStatus",
     "headers": {"x-client-platform": "web",
                 "Origin": "https://www.nba.com",
                 "Referer": "https://www.nba.com/"}},
    {"id": "skyscanner", "name": "Skyscanner", "domain": "skyscanner.net",
     "endpoint": "https://mobile.ds.skyscanner.net/g/traveller-auth-service/accounts/v2/search",
     "headers": {"User-Agent": "Skyscanner/7.198 (Android 11; Mobile)",
                 "Origin": "https://www.skyscanner.net",
                 "x-skyscanner-client": "skyscanner_android_app",
                 "x-skyscanner-client-version": "7.198"}},
    {"id": "espn", "name": "ESPN", "domain": "espn.com",
     "endpoint": "https://registerdisney.go.com/jgc/v8/client/ESPN-ONESITE.WEB-PROD/guest-flow?langPref=en&feature=no-password-reuse",
     "headers": {"Origin": "https://cdn.registerdisney.go.com",
                 "Referer": "https://cdn.registerdisney.go.com/"}},
]
for service in SERVICES:
    service.update(method="email validation", enabled=True, skip_reason="",
                   engine="MyRecon selected checks", source="User Scanner review")


def permitted(request, row):
    """Exact email-only POST allowlist in addition to the existing guard."""
    import json
    if request.method != "POST" or str(request.url) != row["endpoint"]:
        return False
    try:
        payload = json.loads(request.content)
    except (ValueError, TypeError):
        return False
    return (isinstance(payload, dict) and set(payload) == {"email"}
            and isinstance(payload.get("email"), str))


def verdict(service, response):
    if response.status_code in (403, 429):
        return {"rateLimit": True}
    try:
        data = response.json()
    except ValueError:
        return None
    if service == "huggingface" and response.status_code == 200:
        # Accept a JSON string or message/error/success field; HTML stays unknown.
        message = data if isinstance(data, str) else (
            data.get("message") or data.get("error") or data.get("success")
        ) if isinstance(data, dict) else None
        if isinstance(message, str):
            lower = message.lower()
            if "already exists" in lower:
                return {"exists": True}
            if message.strip() == "This email address is available.":
                return {"exists": False}
    elif service == "hackerrank" and response.status_code == 200 and isinstance(data, dict):
        errors = data.get("errors")
        messages = [errors] if isinstance(errors, str) else errors if isinstance(errors, list) else []
        taken = data.get("internal_status_code") == "already_registered" or any(
            isinstance(message, str) and "already registered" in message.lower() for message in messages)
        if taken and data.get("status") is not True:
            return {"exists": True}
        if data.get("status") is True and not errors and not data.get("internal_status_code"):
            return {"exists": False}
    elif service == "wix" and isinstance(data, dict):
        if response.status_code == 200 and isinstance(data.get("accountsData"), list) and data["accountsData"]:
            return {"exists": True}
        if response.status_code == 404:
            return {"exists": False}
    elif service == "mewe" and response.status_code == 200 and isinstance(data, dict):
        if data.get("exists") is True:
            return {"exists": True}
        if data.get("exists") is False:
            return {"exists": False}
    elif service == "medal" and response.status_code == 200 and isinstance(data, dict):
        if data.get("exists") is True:
            return {"exists": True}
        if data.get("exists") is False:
            return {"exists": False}
    elif service == "nba" and isinstance(data, dict):
        if response.status_code == 200 and data.get("status") == "success":
            return {"exists": True}
        if response.status_code == 400:
            codes = data.get("errorCodes") if isinstance(data.get("errorCodes"), list) else []
            msg = str((data.get("data") or {}).get("message", "")).lower() if isinstance(data.get("data"), dict) else ""
            if "INVALID_PROFILE_STATUS" in codes or "profile not found" in msg:
                return {"exists": False}
    elif service == "skyscanner" and isinstance(data, dict):
        if response.status_code == 200:
            methods = data.get("preferred_login_methods") or data.get("providers")
            if isinstance(methods, list) and methods:
                return {"exists": True}
        elif response.status_code == 404:
            if data.get("code") == 404 or "not found" in str(data.get("message", "")).lower():
                return {"exists": False}
    elif service == "espn" and response.status_code == 200 and isinstance(data, dict):
        flow = (data.get("data") or {}).get("guestFlow") if isinstance(data.get("data"), dict) else None
        if flow in ("LOGIN_FLOW", "RECOVERY_FLOW"):
            return {"exists": True}
        if flow == "REGISTRATION_FLOW":
            return {"exists": False}
    return None


async def check(email, client, row):
    payload = {"email": email}
    headers = {"Accept": "application/json", **(row.get("headers") or {})}
    response = await client.post(row["endpoint"], json=payload, headers=headers)
    return verdict(row["id"], response)
