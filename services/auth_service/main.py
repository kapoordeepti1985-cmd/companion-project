"""Auth service: email sign-in codes, accounts, tokens. Port 8001."""
from __future__ import annotations

import datetime as dt
import hmac
import re
import uuid

import logging

from fastapi import Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from common import push  # noqa: F401  (its job sends the alerts to phones)
from common import audit, crypto, features, internal, jobs, mailer, phones, pincodes, sites, test_site
from common.config import settings
from common.security import (REFRESH_COOKIE, CurrentUser, clear_auth_cookies, current_user, require_admin, set_auth_cookies, decode, hash_password, check_password, hash_secret, make_access_token,
                             make_signup_token, new_otp, new_refresh_token, require_internal)
from common.me_api import public_user as _public_user
from common.store import get_store
from common.textsafety import mask_contacts
from common.web import age_on, client_ip, create_app, jsonable, new_id, now

app = create_app("auth-service")


@jobs.handler("email.code")
def _send_code_job(p: dict):
    mailer.send_code(p["app"], p["email"], p["code"])


@jobs.handler("email.notice")
def _send_notice_job(p: dict):
    """Emails for notifications (booking requested, accepted, auto-rejected, money held or returned…)."""
    from common import notices
    u = get_store().get("users", {"user_id": uuid.UUID(p["user_id"])})
    if not u or not u.get("email") or u["email"].endswith(".test") or u.get("status") in ("deleted", "banned", "deactivated"):
        return
    msg = notices.render(p["kind"], p.get("payload") or {}, u)
    if msg:
        mailer.send(u["email"], *msg, reply_to=settings.contact_email if p["kind"] in notices.ANSWER_BY_EMAIL else None)


@app.on_event("startup")
def _start_jobs():
    sites.each(_claim_known_phones)
    jobs.start_worker()
log = logging.getLogger("auth")
APPS = {"dating": {"member"}, "companion": {"seeker", "companion"}}
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MAX_CODES_PER_10_MIN = 5
MAX_ATTEMPTS = 5


class OtpRequest(BaseModel):
    app: str
    email: str


class OtpVerify(BaseModel):
    app: str
    email: str
    code: str = Field(min_length=6, max_length=6)


class PasswordLogin(BaseModel):
    app: str
    email: str
    password: str = Field(min_length=1, max_length=200)


class NewPassword(BaseModel):
    code: str = Field(min_length=6, max_length=6)
    password: str = Field(min_length=8, max_length=200)


class Signup(BaseModel):
    signup_token: str
    date_of_birth: dt.date | None = None
    gender: str | None = Field(default=None, min_length=1, max_length=30)
    terms: bool = False   # dating: ticked "I'm 18 or older and agree to the terms and the privacy policy"
    adult: bool = False   # the short sign-up in the booking popup: "By continuing you confirm you are 18 or older"
    password: str | None = Field(default=None, min_length=8, max_length=200)   # optional: an email code always works
    role: str
    display_name: str = Field(min_length=1, max_length=40)
    prefers: str | None = None  # companion app: 'women' | 'men' | 'anyone'
    pincode: str | None = None
    phone: str | None = Field(default=None, max_length=25)


PREFERS = {"women", "men", "anyone"}
DATING_GENDERS = ("woman", "man", "non-binary", "other")


class PrefersIn(BaseModel):
    prefers: str


class RefreshIn(BaseModel):
    refresh_token: str | None = None  # browsers send the httpOnly cookie instead


def _norm(app_name: str, email: str) -> tuple[str, str]:
    if app_name not in APPS:
        raise HTTPException(400, "Unknown app")
    email = email.strip().lower()
    if not EMAIL_RE.match(email) or len(email) > 254:
        raise HTTPException(400, "Enter a valid email address")
    return app_name, email


def _issue(user: dict, response: Response, refresh: str | None = None) -> dict:
    """refresh: the long sign-in this person already has; without it they get a new one."""
    s = get_store()
    until = {"expires_at": now() + dt.timedelta(days=settings.refresh_days)}
    ttl = settings.refresh_days * 86400
    if refresh is None:
        refresh = new_refresh_token()
        s.insert("sessions", {"refresh_hash": hash_secret(refresh), "user_id": user["user_id"], "device_label": "web",
                              "created_at": now(), **until}, ttl=ttl)
    # if_: someone who signed out at this very moment stays signed out
    elif not s.update("sessions", {"refresh_hash": hash_secret(refresh)}, until, if_={"user_id": user["user_id"]}, ttl=ttl):
        clear_auth_cookies(response)
        raise HTTPException(401, "Sign in again")
    s.update("users", {"user_id": user["user_id"]}, {"last_active_at": now()})
    admin = user["email"] in settings.admin_emails
    access = make_access_token(user["user_id"], user["app"], user["role"], user["email"], admin)
    set_auth_cookies(response, access, refresh)
    out = {"user": _public_user(user, admin)}
    if settings.tokens_in_body:  # tests and non-browser clients only; browsers use the cookies
        out.update(access_token=access, refresh_token=refresh)
    return out


# ---------------- sign-in protection: lock after too many wrong codes ----------------

def _locked_for(subject: str) -> int:
    """Minutes left on a lock, or 0."""
    lock = get_store().get("login_locks", {"subject": subject})
    if lock and lock["locked_until"] > now():
        return max(1, int((lock["locked_until"] - now()).total_seconds() // 60) + 1)
    return 0


def _check_locks(*subjects: str):
    for sub in subjects:
        mins = _locked_for(sub)
        if mins:
            raise HTTPException(429, f"Too many wrong attempts. Sign-in is locked for {mins} more minute{'s' if mins != 1 else ''}.")


def _count(subject: str, minutes: int) -> int:
    return len(get_store().select("login_failures", {"subject": subject},
                                  ranges=[("created_at", ">", now() - dt.timedelta(minutes=minutes))]))


def _note_failure(subject: str, limit: int):
    s = get_store()
    s.insert("login_failures", {"subject": subject, "created_at": now()})
    if _count(subject, 15) >= limit:
        s.insert("login_locks", {"subject": subject, "locked_until": now() + dt.timedelta(minutes=settings.login_lock_minutes)})


def _check_dating_open(app_name: str, email: str) -> None:
    """Live, the dating website takes members only once it has an address of its own (deploy/server/set-dating-domain.sh)."""
    if app_name == "dating" and not settings.dating_open and email not in settings.admin_emails:
        raise HTTPException(403, "This website isn't open yet.")


def _check_test_site(email: str) -> None:
    if test_site.on() and not test_site.may_sign_in(email):
        raise HTTPException(403, "This is a private test website. Only its owner can sign in here.")


@app.post("/auth/otp/request")
def request_code(body: OtpRequest, request: Request):
    app_name, email = _norm(body.app, body.email)
    _check_test_site(email)
    _check_dating_open(app_name, email)
    ip = client_ip(request)
    _check_locks(f"ip:{ip}", f"email:{app_name}:{email}")
    if _count(f"codes-ip:{ip}", 60) >= settings.code_requests_per_ip_hour:
        raise HTTPException(429, "Too many codes asked for from this network. Try again in an hour.")
    s = get_store()
    s.insert("login_failures", {"subject": f"codes-ip:{ip}", "created_at": now()})
    recent = s.select("otp_codes", {"app": app_name, "email": email},
                      ranges=[("created_at", ">", now() - dt.timedelta(minutes=10))])
    if len(recent) >= MAX_CODES_PER_10_MIN:
        raise HTTPException(429, "Too many codes asked for. Try again in 10 minutes.")
    code = new_otp()
    s.insert("otp_codes", {"app": app_name, "email": email, "created_at": now(),
                           "code_hash": hash_secret(code), "attempts": 0, "used": False})
    jobs.enqueue("email.code", {"app": app_name, "email": email, "code": code})  # sent by the job worker
    out = {"sent": True}
    if settings.mail_mode != "smtp" and settings.dev_expose_otp:
        out["dev_code"] = code  # local testing only; off when MAIL_MODE=smtp
    return out


@app.post("/auth/otp/verify")
def verify_code(body: OtpVerify, request: Request, response: Response):
    app_name, email = _norm(body.app, body.email)
    _use_code(app_name, email, body.code, client_ip(request))
    user = _account(app_name, email) or _new_admin(app_name, email)
    if user:
        return {"needs_signup": False, **_issue(user, response)}
    return {"needs_signup": True, "signup_token": make_signup_token(app_name, email)}


def _new_admin(app_name: str, email: str) -> dict | None:
    """An admin (ADMIN_EMAILS) never fills in the sign-up form: the first right code makes the account."""
    if app_name != "companion" or email not in settings.admin_emails:
        return None
    return _create({"app": app_name, "role": "seeker", "email": email, "is_fake": _signups_are_test(app_name)}, "Admin")


def _create(values: dict, display_name: str) -> dict:
    """A new account with its profile. 409 when the email already has one."""
    s = get_store()
    user_id, key = new_id(), {"app": values["app"], "email": values["email"]}
    phone = crypto.decrypt(values.get("phone"))
    s.insert("users", {**values, "user_id": user_id, "email_verified_at": now(), "status": "active", "created_at": now(), "last_active_at": now()})
    # the email claim comes after the user row (foreign key); if someone else won the race, undo
    if not s.insert("users_by_email", {**key, "user_id": user_id}, if_not_exists=True):
        s.delete("users", {"user_id": user_id})
        raise HTTPException(409, "An account with this email already exists. Sign in instead.")
    if phone:
        try:
            _claim_phone(values["app"], user_id, phone)
        except HTTPException:
            s.delete("users", {"user_id": user_id})   # takes the email claim with it
            raise
    born = values.get("date_of_birth")
    s.insert("profiles", {
        "user_id": user_id, "app": values["app"], "display_name": display_name,
        "gender": values.get("gender"), "birth_year": born.year if born else None,
        "is_verified": False, "updated_at": now(),
    })
    return s.get("users", {"user_id": user_id})


# ---------------- one account per mobile number ----------------

def _phone_key(app_name: str, phone: str) -> dict:
    return {"app": app_name, "phone_hash": crypto.fingerprint(phone)}


def _claim_phone(app_name: str, user_id: uuid.UUID, phone: str) -> None:
    """Refused when another account has the number. The database lets only one of two at the same moment through."""
    s, key = get_store(), _phone_key(app_name, phone)
    if s.insert("users_by_phone", {**key, "user_id": user_id}, if_not_exists=True):
        return
    if (s.get("users_by_phone", key) or {}).get("user_id") != user_id:
        raise HTTPException(409, "This mobile number already has an account. Sign in with the email of that account, or use another number.")


def _free_phone(app_name: str, user_id: uuid.UUID, phone: str | None) -> None:
    if phone:
        s, key = get_store(), _phone_key(app_name, phone)
        if (s.get("users_by_phone", key) or {}).get("user_id") == user_id:
            s.delete("users_by_phone", key)


def _save_with_phone(u: dict, phone: str | None, values: dict) -> None:
    """Changes an account and its number. Keeping the number it already has is always fine."""
    old = crypto.decrypt(u.get("phone"))
    if phone and phone != old:
        _claim_phone(u["app"], u["user_id"], phone)
    get_store().update("users", {"user_id": u["user_id"]}, {**values, "phone": crypto.encrypt(phone)})
    if phone != old:
        _free_phone(u["app"], u["user_id"], old)


def _claim_known_phones() -> None:
    """At every start: numbers saved before this rule, or by the previous version during an update. Where a number is
    on several accounts already, the oldest account holds it; the others are left as they are and marked in Admin."""
    s = get_store()
    for u in sorted((u for u in s.scan("users", limit=1_000_000) if u.get("phone") and u.get("status") != "deleted"), key=lambda u: u["created_at"]):
        phone = crypto.decrypt(u["phone"])
        if phone and phone.startswith("+"):
            s.insert("users_by_phone", {**_phone_key(u["app"], phone), "user_id": u["user_id"]}, if_not_exists=True)


def _use_code(app_name: str, email: str, code: str, ip: str) -> None:
    """The newest emailed code, right and not used before; otherwise refused."""
    _check_locks(f"ip:{ip}", f"email:{app_name}:{email}")
    s = get_store()
    rows = s.select("otp_codes", {"app": app_name, "email": email}, limit=1)
    if not rows:
        raise HTTPException(400, "Ask for a new code")
    row = rows[0]
    if row["used"] or (row["attempts"] or 0) >= MAX_ATTEMPTS:
        raise HTTPException(400, "Ask for a new code")
    key = {"app": app_name, "email": email, "created_at": row["created_at"]}
    if not hmac.compare_digest(hash_secret(code.strip()), row["code_hash"]):
        s.update("otp_codes", key, {"attempts": (row["attempts"] or 0) + 1})
        _note_failure(f"email:{app_name}:{email}", settings.login_fail_limit)
        _note_failure(f"ip:{ip}", settings.login_ip_fail_limit)
        raise HTTPException(400, "That code is not right")
    if not s.update("otp_codes", key, {"used": True}, if_={"used": False}):
        raise HTTPException(400, "Ask for a new code")


def _account(app_name: str, email: str) -> dict | None:
    """The account of someone who has just proved who they are; refused when it can't sign in."""
    s = get_store()
    link = s.get("users_by_email", {"app": app_name, "email": email})
    if not link:
        return None
    user = s.get("users", {"user_id": link["user_id"]})
    if user["status"] == "deactivated":
        raise HTTPException(403, "This account is deactivated because you asked to delete it. To keep it, write to us through the Contact page.")
    if user["status"] in ("banned", "deleted", "suspended"):
        raise HTTPException(403, "This account can't sign in")
    return user


@app.post("/auth/password/login")
def password_login(body: PasswordLogin, request: Request, response: Response):
    """Email and password, for people who have set one. A wrong password never says whether the account exists, and
    its lock doesn't stop the emailed codes. Admins sign in with a code only."""
    app_name, email = _norm(body.app, body.email)
    ip = client_ip(request)
    _check_locks(f"ip:{ip}", f"password:{app_name}:{email}")
    s = get_store()
    link = s.get("users_by_email", {"app": app_name, "email": email})
    user = s.get("users", {"user_id": link["user_id"]}) if link and email not in settings.admin_emails else None
    if not check_password(body.password, (user or {}).get("password_hash")):
        _note_failure(f"password:{app_name}:{email}", settings.login_fail_limit)
        _note_failure(f"ip:{ip}", settings.login_ip_fail_limit)
        raise HTTPException(400, "The email or password is not right. You can also get a code by email.")
    return _issue(_account(app_name, email), response)


@app.put("/auth/me/password")
def set_password(body: NewPassword, request: Request, response: Response, user: CurrentUser = Depends(current_user)):
    """Set, change or replace a forgotten password. It needs a fresh emailed code, and signs out every other device."""
    if user.admin or user.email in settings.admin_emails:
        raise HTTPException(400, "Admin accounts sign in with an emailed code only")
    _use_code(user.app, user.email, body.code, client_ip(request))
    s = get_store()
    s.update("users", {"user_id": user.user_id}, {"password_hash": hash_password(body.password)})
    _sign_out_everywhere(user.user_id)
    audit.record(user, "account.password_set", "user", user.user_id, {}, request)
    return _issue(s.get("users", {"user_id": user.user_id}), response)


@app.post("/auth/signup")
def signup(body: Signup, response: Response):
    data = decode(body.signup_token, "signup")
    app_name, email = data["app"], data["email"]
    _check_test_site(email)
    _check_dating_open(app_name, email)
    if app_name == "dating":
        if not body.terms:
            raise HTTPException(400, "Please tick the box to agree to the terms and the privacy policy")
        if mask_contacts(body.display_name)[1]:
            raise HTTPException(400, "Use only your first name here, without a number or a handle")
    if body.role not in APPS[app_name]:
        raise HTTPException(400, f"Role must be one of {sorted(APPS[app_name])}")
    # A customer of the helper marketplace signs up with a name and a mobile number, and confirms being 18+; the
    # pincode comes with the booking. Helpers, dating and the old companion listing need every field.
    short = app_name == "companion" and body.role == "seeker" and not features.on("companion_listing")
    if short and body.date_of_birth is None:
        if not body.adult:
            raise HTTPException(400, "Please confirm you are 18 or older")
        if not (body.phone or "").strip():
            raise HTTPException(400, "Enter your mobile number")
    elif body.date_of_birth is None:
        raise HTTPException(400, "Enter your date of birth")
    elif age_on(body.date_of_birth) < 18:
        raise HTTPException(400, "You must be 18 or older to join")
    elif age_on(body.date_of_birth) > 100:
        raise HTTPException(400, "Check your date of birth")
    if not body.gender and not short:
        raise HTTPException(400, "Choose your gender")
    gender = body.gender.lower() if body.gender else None
    if app_name == "dating":
        gender = {"female": "woman", "male": "man"}.get(gender, gender)
        if gender not in DATING_GENDERS:
            raise HTTPException(400, f"Gender must be one of {list(DATING_GENDERS)}")
    if body.prefers is not None and body.prefers not in PREFERS:
        raise HTTPException(400, f"prefers must be one of {sorted(PREFERS)}")
    if app_name == "companion":  # the full sign-up form asks for everything
        if not body.pincode and not short:
            raise HTTPException(400, "Enter your pincode")
        # only the old companion listing uses this; the helper marketplace doesn't ask
        if body.role == "seeker" and not body.prefers and features.on("companion_listing"):
            raise HTTPException(400, "Choose who you would like to spend time with")
    place = _place(body.pincode) if body.pincode else {}
    phone = phones.clean(body.phone)
    if get_store().get("users_by_email", {"app": app_name, "email": email}):
        raise HTTPException(409, "An account with this email already exists. Sign in instead.")
    user = _create({
        "app": app_name, "role": body.role, "email": email, "date_of_birth": body.date_of_birth, "gender": gender,
        "prefers": body.prefers, **place, "phone": crypto.encrypt(phone), "is_fake": _signups_are_test(app_name),
        "password_hash": hash_password(body.password) if body.password and email not in settings.admin_emails else None,
        "terms_accepted_at": now() if body.terms else None,
    }, body.display_name.strip())
    return _issue(user, response)


@app.post("/auth/refresh")
def refresh(request: Request, response: Response, body: RefreshIn | None = None):
    """Opening the app again: 30 more days on the same long sign-in. It is not replaced by a new one: a phone saves
    cookies late and can lose the answer on a bad connection, and would then be left with one that no longer works."""
    s = get_store()
    token = (body and body.refresh_token) or request.cookies.get(REFRESH_COOKIE)
    sess = token and s.get("sessions", {"refresh_hash": hash_secret(token)})
    if not sess or sess["expires_at"] < now():
        clear_auth_cookies(response)
        raise HTTPException(401, "Sign in again")
    user = s.get("users", {"user_id": sess["user_id"]})
    if not user or user["status"] in ("banned", "deleted", "suspended", "deactivated"):
        s.delete("sessions", {"refresh_hash": sess["refresh_hash"]})
        raise HTTPException(403, "This account can't sign in")
    return _issue(user, response, token)


@app.post("/auth/logout")
def logout(request: Request, response: Response, body: RefreshIn | None = None):
    token = (body and body.refresh_token) or request.cookies.get(REFRESH_COOKIE)
    if token:
        get_store().delete("sessions", {"refresh_hash": hash_secret(token)})
    clear_auth_cookies(response)
    return {"ok": True}


def _signups_are_test(app_name: str) -> bool:
    """SIGNUPS_ARE_TEST in .env: true before launch (new sign-ups are test accounts), false when live."""
    return settings.signups_are_test


def _place(pin: str) -> dict:
    found = pincodes.lookup(pin)
    if not found:
        raise HTTPException(400, "That pincode was not found. Check the 6 digits.")
    return {"pincode": found["pincode"], "state": found["state"], "district": found["district"]}


class AddressIn(BaseModel):
    pincode: str
    address_line: str | None = Field(default=None, max_length=200)


@app.put("/auth/me/address")
def set_address(body: AddressIn, user: CurrentUser = Depends(current_user)):
    """Private address. State and district always come from the pincode."""
    values = _place(body.pincode)
    if body.address_line is not None:
        values["address_line"] = crypto.encrypt(body.address_line.strip())
    s = get_store()
    s.update("users", {"user_id": user.user_id}, values)
    return _public_user(s.get("users", {"user_id": user.user_id}), user.admin)


class PhoneIn(BaseModel):
    phone: str = Field(min_length=1, max_length=25)


@app.put("/auth/me/phone")
def set_phone(body: PhoneIn, user: CurrentUser = Depends(current_user)):
    """Private. The other side of a booking sees it once a helper has taken the job."""
    s = get_store()
    _save_with_phone(s.get("users", {"user_id": user.user_id}), phones.clean(body.phone), {})
    return _public_user(s.get("users", {"user_id": user.user_id}), user.admin)


class BecomeHelperIn(BaseModel):
    date_of_birth: dt.date | None = None   # only what the short customer sign-up didn't ask
    gender: str | None = Field(default=None, min_length=1, max_length=30)
    pincode: str
    phone: str = Field(min_length=1, max_length=25)


@app.post("/auth/me/become-helper", dependencies=[Depends(features.needs("helper_signup"))])
def become_helper(body: BecomeHelperIn, request: Request, response: Response, user: CurrentUser = Depends(current_user)):
    """A customer starts working with us, with the same email. An account is either a customer or a helper, so open
    bookings and wallet money are settled first. They still choose their services and wait for approval."""
    if user.app != "companion" or user.role != "seeker":
        raise HTTPException(403, "Only a customer account can become a helper account")
    s = get_store()
    u = s.get("users", {"user_id": user.user_id})
    if u["role"] != "seeker":
        raise HTTPException(409, "This is a helper account already. Please sign in again.")
    born = u.get("date_of_birth") or body.date_of_birth
    gender = u.get("gender") or (body.gender or "").lower()
    if not born:
        raise HTTPException(400, "Enter your date of birth")
    if age_on(born) < 18:
        raise HTTPException(400, "You must be 18 or older to join")
    if age_on(born) > 100:
        raise HTTPException(400, "Check your date of birth")
    if not gender:
        raise HTTPException(400, "Choose your gender")
    place, phone = _place(body.pincode), phones.clean(body.phone)
    if internal.get(settings.booking_url, f"/internal/account/{user.user_id}/open-bookings")["open"]:
        raise HTTPException(409, "You still have a booking or regular visits open. Finish or cancel them first, or use another email to work with us.")
    money = internal.get(settings.payment_url, f"/internal/account/{user.user_id}/money")
    if money["balance_paise"] > 0 or money["held_paise"] > 0:
        raise HTTPException(409, "Your wallet still has money for bookings. Use it first, or use another email to work with us.")
    _save_with_phone(u, phone, {"role": "companion", "date_of_birth": born, "gender": gender, **place})
    s.update("profiles", {"user_id": user.user_id}, {"gender": gender, "birth_year": born.year, "updated_at": now()})
    audit.record(user, "account.become_helper", "user", user.user_id, {}, request)
    return _issue(s.get("users", {"user_id": user.user_id}), response)


@app.put("/auth/me/prefers")
def set_prefers(body: PrefersIn, user: CurrentUser = Depends(current_user)):
    """Who the person would like to spend time with. Only used to order the companion list."""
    if body.prefers not in PREFERS:
        raise HTTPException(400, f"prefers must be one of {sorted(PREFERS)}")
    s = get_store()
    s.update("users", {"user_id": user.user_id}, {"prefers": body.prefers})
    return _public_user(s.get("users", {"user_id": user.user_id}), user.admin)


class DeleteMeIn(BaseModel):
    confirm: str = ""   # the person types DELETE
    reason: str | None = Field(default=None, max_length=500)


def _rs(paise: int) -> str:
    return f"₹{paise / 100:,.0f}"


def deletion_blockers(user_id) -> list[str]:
    """What has to be settled first: open bookings, and money that still belongs to the person."""
    out = []
    if True:   # noqa: SIM108
        try:
            n = internal.get(settings.booking_url, f"/internal/account/{user_id}/open-bookings")["open"]
            if n:
                out.append(f"You have {n} booking{'s' if n > 1 else ''} still open (requested, upcoming or under review). "
                           "Cancel or finish them first.")
            m = internal.get(settings.payment_url, f"/internal/account/{user_id}/money")
            if m["balance_paise"] > 0:
                out.append(f"Your wallet still has {_rs(m['balance_paise'])}. Use it, or ask us for a refund through the Contact page, "
                           "before deleting the account.")
            if m["unpaid_payouts_paise"] > 0:
                out.append(f"{_rs(m['unpaid_payouts_paise'])} of your earnings hasn't been sent to your bank yet. "
                           "Wait until it is paid out.")
        except HTTPException as e:
            if e.status_code >= 500:
                raise HTTPException(503, "We couldn't check your bookings and wallet right now. Please try again in a minute.")
            raise
    return out


@app.get("/auth/me/deletion-check")
def deletion_check(user: CurrentUser = Depends(current_user)):
    """Shown before the delete button: what (if anything) has to be done first."""
    blockers = deletion_blockers(user.user_id) if user.app == "companion" else []
    return {"can_delete": not blockers, "blockers": blockers}


@app.delete("/auth/me")
def delete_me(request: Request, response: Response, body: DeleteMeIn | None = None, user: CurrentUser = Depends(current_user)):
    """The person asks to delete their account. It is deactivated straight away (signed out everywhere, hidden from
    every list, can't sign in) and an admin reviews the request; only an admin deletes the data."""
    s = get_store()
    u = s.get("users", {"user_id": user.user_id})
    if not u or u.get("status") in ("deleted", "deactivated"):
        raise HTTPException(404, "Account not found")
    if body is not None and body.confirm and body.confirm.strip().upper() != "DELETE":
        raise HTTPException(400, "Type DELETE to confirm")
    if u["app"] == "companion":
        blockers = deletion_blockers(user.user_id)
        if blockers:
            raise HTTPException(409, " ".join(blockers))
        internal.post(settings.booking_url, f"/internal/account/{user.user_id}/close")
    internal.post(settings.profile_url, f"/internal/profiles/{user.user_id}/hide")
    prof = internal.post(settings.profile_url, "/internal/profiles/batch", {"ids": [str(user.user_id)]}).get(str(user.user_id)) or {}
    s.update("users", {"user_id": user.user_id}, {"status": "deactivated"})
    s.insert("deletion_requests", {"user_id": user.user_id, "app": u["app"], "email": u["email"],
                                   "display_name": prof.get("display_name"), "reason": (body.reason if body else None),
                                   "status": "pending", "requested_at": now()})
    _sign_out_everywhere(user.user_id, response)
    audit.record(user, "account.deletion_requested", "user", user.user_id, {"app": u["app"]}, request)
    log.info("user %s asked to delete their account (deactivated, waiting for an admin)", user.user_id)
    if u["email"] and not u["email"].endswith(".test"):
        jobs.enqueue("email.account", {"app": u["app"], "email": u["email"], "kind": "requested"})
    return {"deactivated": True, "status": "deletion_requested"}


def _sign_out_everywhere(user_id, response: Response | None = None) -> None:
    from common import security
    s = get_store()
    for row in s.scan("sessions", limit=100000):
        if row.get("user_id") == user_id:
            s.delete("sessions", {"refresh_hash": row["refresh_hash"]})
    security._status_cache.pop(user_id, None)   # this token stops working now, not in 30 seconds
    if response is not None:
        clear_auth_cookies(response)


def erase_account(user_id: uuid.UUID) -> dict:
    """Admin only: removes the person's data and closes the account for good. The email is freed."""
    s = get_store()
    u = s.get("users", {"user_id": user_id})
    if not u:
        raise HTTPException(404, "No such user")
    if u["app"] == "companion":
        internal.post(settings.booking_url, f"/internal/account/{user_id}/close")
    if u["app"] == "companion":
        internal.post(settings.booking_url, f"/internal/account/{user_id}/erase")
    if u["app"] == "dating":   # before the profile: if one of these fails, the admin can press Delete again
        internal.post(settings.chat_url, f"/internal/members/{user_id}/erase")
        internal.post(settings.match_url, f"/internal/members/{user_id}/erase")
    internal.post(settings.profile_url, f"/internal/profiles/{user_id}/erase")
    _free_phone(u["app"], user_id, crypto.decrypt(u.get("phone")))
    s.update("users", {"user_id": user_id}, {"status": "deleted", "phone": None, "address_line": None, "pincode": None})
    s.delete("users_by_email", {"app": u["app"], "email": u["email"]})
    if u["app"] == "dating":
        s.update("users", {"user_id": user_id}, {"password_hash": None, "state": None, "district": None})
        jobs.enqueue("account.forget", {"user_id": str(user_id)}, after=now() + dt.timedelta(days=KEEP_REGISTRATION_DAYS))
    _sign_out_everywhere(user_id)
    _kick(user_id)
    return u


# IT Rules 2021, rule 3(1)(h): what was given at registration is kept for 180 days after an account is closed.
KEEP_REGISTRATION_DAYS = 180


@jobs.handler("account.forget")
def _forget_account(p: dict):
    """180 days after a dating account was deleted: the email, date of birth and gender go too."""
    s, key = get_store(), {"user_id": uuid.UUID(p["user_id"])}
    if (s.get("users", key) or {}).get("status") != "deleted":
        return
    s.update("users", key, {"email": None, "date_of_birth": None, "gender": None})
    s.update("profiles", key, {"gender": None, "birth_year": None})
    if s.get("deletion_requests", key):
        s.update("deletion_requests", key, {"email": None, "display_name": None})


def _open_reports(u: dict) -> None:
    """Dating: deleting removes the chats, so reports about the person are decided first."""
    if u["app"] == "dating" and any((get_store().get("reports", {"report_id": r["report_id"]}) or {}).get("status") == "open"
                                    for r in get_store().select("reports_by_reported", {"reported_id": u["user_id"]})):
        raise HTTPException(409, "There is an open report about this person. Decide it first (Reports), because deleting removes the chats.")


def _kick(user_id) -> None:
    try:
        internal.post(settings.chat_url, f"/internal/members/{user_id}/kick")
    except HTTPException:
        log.warning("could not close the live connection of %s", user_id)   # it ends by itself within 30 seconds


def _apply_status(user_id: uuid.UUID, status: str) -> None:
    """Suspended or banned: out of every list, refused everywhere, live connection closed. Active again: back in the lists."""
    get_store().update("users", {"user_id": user_id}, {"status": status})
    on = status in ("active", "paused")
    try:
        internal.post(settings.profile_url, f"/internal/profiles/{user_id}/{'show' if on else 'hide'}")
    except HTTPException:
        log.warning("could not %s the profile of %s", "show" if on else "hide", user_id)
    if not on:
        _kick(user_id)   # and the long sign-in is refused from now on (refresh)
    from common import security
    security._status_cache.pop(user_id, None)


# ---------------- admin: deletion requests ----------------

@app.get("/admin/deletion-requests")
def admin_deletion_requests(status: str = "pending", admin: CurrentUser = Depends(require_admin)):
    """People who asked to delete their account (their account is already deactivated)."""
    rows = [r for r in get_store().scan("deletion_requests", limit=100000) if r["app"] == admin.app and r["status"] == status]
    out = []
    for r in sorted(rows, key=lambda x: x["requested_at"]):
        item = jsonable(r)
        u = get_store().get("users", {"user_id": r["user_id"]}) or {}
        item["role"] = u.get("role")
        if r["app"] == "companion" and status == "pending":   # anything still open since the request?
            try:
                item["blockers"] = deletion_blockers(r["user_id"])
            except HTTPException:
                item["blockers"] = ["Couldn't check bookings and wallet right now"]
        out.append(item)
    return out


@app.post("/admin/deletion-requests/{user_id}/delete")
def admin_approve_deletion(user_id: uuid.UUID, request: Request, admin: CurrentUser = Depends(require_admin)):
    """Deletes the account for good: name, photos and profile text are erased; records stay without the name."""
    s = get_store()
    r = s.get("deletion_requests", {"user_id": user_id})
    if not r or r["status"] != "pending" or r["app"] != admin.app:
        raise HTTPException(404, "No pending request for this account")
    if r["app"] == "companion":
        blockers = deletion_blockers(user_id)
        if blockers:
            raise HTTPException(409, "Settle these first: " + " ".join(blockers))
    _open_reports(r)
    u = erase_account(user_id)
    s.update("deletion_requests", {"user_id": user_id}, {"status": "deleted", "decided_by": admin.user_id, "decided_at": now()})
    audit.record(admin, "user.delete", "user", user_id, {"email": u["email"], "on_request": True}, request)
    if u["email"] and not u["email"].endswith(".test"):
        jobs.enqueue("email.account", {"app": u["app"], "email": u["email"], "kind": "deleted"})
    return {"deleted": True}


@app.post("/admin/deletion-requests/{user_id}/restore")
def admin_restore_account(user_id: uuid.UUID, request: Request, admin: CurrentUser = Depends(require_admin)):
    """The person changed their mind (or the request wasn't theirs): the account works again."""
    s = get_store()
    r = s.get("deletion_requests", {"user_id": user_id})
    if not r or r["status"] != "pending" or r["app"] != admin.app:
        raise HTTPException(404, "No pending request for this account")
    s.update("users", {"user_id": user_id}, {"status": "active"})
    internal.post(settings.profile_url, f"/internal/profiles/{user_id}/show")
    s.update("deletion_requests", {"user_id": user_id}, {"status": "restored", "decided_by": admin.user_id, "decided_at": now()})
    from common import security
    security._status_cache.pop(user_id, None)
    audit.record(admin, "user.restore", "user", user_id, {"email": r["email"]}, request)
    if r["email"] and not r["email"].endswith(".test"):
        jobs.enqueue("email.account", {"app": r["app"], "email": r["email"], "kind": "restored"})
    return {"restored": True}


TEAM = {"report": ("A member was reported", "A new report is waiting. Nudity, impersonation, threats or someone under 18: act within 2 hours.", "reports"),
        "photo": ("Photos are waiting for a check", "Members can't be seen until their photos are checked.", "photos"),
        "selfie": ("Selfies are waiting for a check", "Members can't like anyone until their selfie is checked.", "verify")}


@jobs.handler("email.team")
def _send_team_job(p: dict):
    """Dating: tells our own mailbox that something waits in Admin. No names: Admin has them."""
    from common.email_html import layout
    from common.notices import _brand, _site_url
    if not settings.contact_email:
        return
    title, text, tab = TEAM[p["what"]]
    brand, url = _brand(p["app"]), _site_url("companion") + f"/admin#{tab}"
    how = 'In Admin, choose "Dating website" at the top first.'
    html = layout(brand=brand, site_url=url, title=title, greeting=text, paragraphs=[how], tone="warn", cta=("Open Admin", url))
    mailer.send(settings.contact_email, f"{title} · {brand}", f"{text}\n\n{how}\n{url}\n", html)


@jobs.handler("email.account")
def _send_account_job(p: dict):
    from common.email_html import layout
    from common.notices import _brand, _site_url
    brand, url = _brand(p["app"]), _site_url(p["app"])
    msgs = {
        "requested": ("We received your request to delete your account",
                      [f"Your {brand} account is now deactivated: you are signed out everywhere and your profile is hidden.",
                       "Our team will review the request and delete your account and data, usually within 7 days. We'll email you when it's done.",
                       "Changed your mind, or didn't ask for this? Reply to this email or write to us through the Contact page before then."],
                      "warn"),
        "deleted": ("Your account was deleted",
                    [f"Your {brand} account has been deleted, as you asked. Your profile, photos and name are gone.",
                     "Records of past bookings and payments are kept for as long as the law requires, without your name on them."],
                    "warn"),
        "restored": ("Your account is active again",
                     [f"Your {brand} account has been restored and the deletion request cancelled. You can sign in as usual."],
                     "success"),
    }
    title, paras, tone = msgs[p["kind"]]
    html = layout(brand=brand, site_url=url, title=title, greeting="Hi,", paragraphs=paras, tone=tone,
                  cta=("Sign in", url + "/signin") if p["kind"] == "restored" else None)
    mailer.send(p["email"], f"{title} · {brand}", "\n\n".join(["Hi,", *paras]) + "\n", html)


CONTACT_TOPICS = {"general": "General question", "safety": "Safety", "account": "Account", "payments": "Payments",
                  "companions": "Becoming a companion", "press": "Press", "booking": "Wants to book a helper", "quote": "Staff quote (business)",
                  "callback": "Call-back (parent care)", "new_service": "New service to add"}
REPLY_TO_RE = re.compile(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+")


@jobs.handler("email.contact")
def _send_contact_job(p: dict):
    """Emails a message from the website's Contact page to our own mailbox. Replying to it answers the sender."""
    from common.email_html import layout
    from common.notices import _brand, _site_url, _when
    m = get_store().get("contact_messages", {"message_id": uuid.UUID(p["message_id"])})
    if not m or not settings.contact_email:
        return
    brand, url = _brand(m["app"]), _site_url(m["app"])
    name = " ".join(m["name"].split())   # one line: it goes into the subject
    topic = CONTACT_TOPICS.get(m["topic"], m["topic"])
    can_reply = REPLY_TO_RE.fullmatch(m["email"]) is not None   # one plain address, nothing else typed into the field
    facts = [("Name", name), ("Email", m["email"]), ("Phone", m.get("phone") or ""), ("About", topic), ("Sent", _when(m["created_at"]))]
    note = (f"Reply to this email to answer {name}." if can_reply else "Their email address looks wrong, so a reply may not reach them.") \
        + " The message is also in Admin, under Messages."
    subject, title = f"{topic}: message from {name} · {brand}", f"New message from {name}"
    why, button = f"This was sent with the contact form on the {brand} website.", ("Open in Admin", url + "/admin#messages")
    if m["topic"] == "new_service":   # a helper picked "Other": the message is the service they named
        subject, title = f"{topic}: {' '.join(m['message'].split())} · {brand}", "A helper suggests a new service"
        note += " To offer this service, add it in Admin, under Services & prices. The helper can then tick it."
        why, button = f"{name} chose \"Other\" in their helper registration on the {brand} website.", ("Add it in Admin", url + "/admin#services")
    subject = f"{'[Test website] ' if test_site.on() else ''}{subject}"
    html = layout(brand=brand, site_url=url, title=title, greeting=m["message"], paragraphs=[], facts=facts,
                  cta=button, note=note, why=why,
                  tone="danger" if m["topic"] == "safety" else "info", preheader=m["message"][:120])
    text = "\n".join([m["message"], "", *(f"{k}: {v}" for k, v in facts if v), "", note, "", why]) + "\n"
    mailer.send(settings.contact_email, subject, text, html, reply_to=m["email"] if can_reply else None)


# ---------------- internal ----------------

@app.get("/internal/users/{user_id}", dependencies=[Depends(require_internal)])
def internal_user(user_id: uuid.UUID):
    u = get_store().get("users", {"user_id": user_id})
    if not u:
        raise HTTPException(404, "No such user")
    out = jsonable(u, drop=("password_hash",))
    out["age"] = age_on(u["date_of_birth"]) if u.get("date_of_birth") else None
    return out


class StatusIn(BaseModel):
    status: str


@app.post("/internal/users/{user_id}/status", dependencies=[Depends(require_internal)])
def internal_set_status(user_id: uuid.UUID, body: StatusIn):
    if body.status not in ("active", "paused", "suspended", "banned"):
        raise HTTPException(400, "Bad status")
    _apply_status(user_id, body.status)
    return {"ok": True}


# ---------------- admin: every user of this app ----------------
# Admins see and manage only the users of the app they signed in to.

ADMIN_STATUSES = ("active", "suspended", "banned")


def _admin_row(u: dict, s) -> dict:
    out = jsonable(u, drop=("password_hash",))
    prof = s.get("profiles", {"user_id": u["user_id"]}) or {}
    out["display_name"] = prof.get("display_name") or ""
    out["phone"] = crypto.decrypt(u.get("phone"))
    holder = s.get("users_by_phone", _phone_key(u["app"], out["phone"])) if out["phone"] else None
    out["phone_repeated"] = bool(holder) and holder["user_id"] != u["user_id"]   # from before the rule: also on an older account
    out.pop("address_line", None)
    out["age"] = age_on(u["date_of_birth"]) if u.get("date_of_birth") else None
    out["is_admin"] = u.get("email") in settings.admin_emails
    out["is_fake"] = u.get("is_fake") is not False   # rows from before this column are test data
    return out


def _target(user_id: uuid.UUID, admin: CurrentUser) -> dict:
    u = get_store().get("users", {"user_id": user_id})
    if not u or u["app"] != admin.app:
        raise HTTPException(404, "No such user")
    if u["user_id"] == admin.user_id:
        raise HTTPException(400, "You cannot change your own account here")
    return u


class UserSearch(BaseModel):
    q: str = Field("", max_length=120)
    role: str = ""
    status: str = ""
    kind: str = ""   # '' = all, 'real', 'fake'
    limit: int = Field(500, ge=1, le=2000)


@app.post("/admin/users/search")
def admin_users(body: UserSearch, admin: CurrentUser = Depends(require_admin)):
    """POST so names and emails being searched never appear in URLs or server logs."""
    s = get_store()
    q, role, status, limit = body.q.strip().lower(), body.role, body.status, body.limit
    rows = []
    for u in s.scan("users", limit=20000):
        if u.get("app") != admin.app:
            continue
        if role and u.get("role") != role:
            continue
        if status and u.get("status") != status:
            continue
        if not status and u.get("status") == "deleted":
            continue
        row = _admin_row(u, s)
        if body.kind and row["is_fake"] != (body.kind == "fake"):
            continue
        if q and q not in (row.get("email") or "").lower() and q not in row["display_name"].lower():
            continue
        rows.append(row)
    rows.sort(key=lambda r: r.get("created_at") or "", reverse=True)
    return {"total": len(rows), "real": sum(1 for r in rows if not r["is_fake"]), "fake": sum(1 for r in rows if r["is_fake"]),
            "users": rows[:max(1, min(limit, 2000))], "roles": sorted(APPS[admin.app])}


@app.get("/admin/users/{user_id}")
def admin_user(user_id: uuid.UUID, admin: CurrentUser = Depends(require_admin)):
    s = get_store()
    u = s.get("users", {"user_id": user_id})
    if not u or u["app"] != admin.app:
        raise HTTPException(404, "No such user")
    return _admin_row(u, s)


class AdminStatusIn(BaseModel):
    status: str


@app.post("/admin/users/{user_id}/status")
def admin_set_status(user_id: uuid.UUID, body: AdminStatusIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    """Activate, suspend or ban. Suspended and banned people cannot sign in or use the app."""
    if body.status not in ADMIN_STATUSES:
        raise HTTPException(400, f"Status must be one of {list(ADMIN_STATUSES)}")
    u = _target(user_id, admin)
    if u["status"] == "deleted":
        raise HTTPException(400, "This account is deleted")
    s = get_store()
    _apply_status(user_id, body.status)
    audit.record(admin, "user.status", "user", user_id, {"from": u["status"], "to": body.status, "email": u["email"]}, request)
    return _admin_row(s.get("users", {"user_id": user_id}), s)


class AdminRoleIn(BaseModel):
    role: str


@app.post("/admin/users/{user_id}/role")
def admin_set_role(user_id: uuid.UUID, body: AdminRoleIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    """Takes effect the next time the person's app refreshes its sign-in (within the token lifetime)."""
    if body.role not in APPS[admin.app]:
        raise HTTPException(400, f"Role must be one of {sorted(APPS[admin.app])}")
    u = _target(user_id, admin)
    s = get_store()
    s.update("users", {"user_id": user_id}, {"role": body.role})
    audit.record(admin, "user.role", "user", user_id, {"from": u["role"], "to": body.role, "email": u["email"]}, request)
    return _admin_row(s.get("users", {"user_id": user_id}), s)


class FakeIn(BaseModel):
    is_fake: bool


@app.post("/admin/users/{user_id}/fake")
def admin_set_fake(user_id: uuid.UUID, body: FakeIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    """Mark an account as test/sample data (true) or a real person (false)."""
    s = get_store()
    u = s.get("users", {"user_id": user_id})
    if not u or u["app"] != admin.app:
        raise HTTPException(404, "No such user")
    s.update("users", {"user_id": user_id}, {"is_fake": body.is_fake})
    audit.record(admin, "user.fake", "user", user_id, {"is_fake": body.is_fake, "email": u["email"]}, request)
    return _admin_row(s.get("users", {"user_id": user_id}), s)


@app.delete("/admin/users/{user_id}")
def admin_delete_user(user_id: uuid.UUID, request: Request, admin: CurrentUser = Depends(require_admin)):
    """Closes the account. The email is freed so the person could sign up again;
    ban instead if they should not come back."""
    u = _target(user_id, admin)
    _open_reports(u)
    erase_account(user_id)   # name, photos and profile text removed; records kept without the name
    s = get_store()
    if (s.get("deletion_requests", {"user_id": user_id}) or {}).get("status") == "pending":
        s.update("deletion_requests", {"user_id": user_id}, {"status": "deleted", "decided_by": admin.user_id, "decided_at": now()})
    audit.record(admin, "user.delete", "user", user_id, {"email": u["email"]}, request)
    return {"deleted": True}
