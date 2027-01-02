"""Emails for in-app notifications: booking requested, accepted, turned down after 24 hours, money held or
returned, wallet running out, payouts… Every notification also goes by email (sent by the job queue).
Sample/test accounts (emails ending in .test) get no email."""
from __future__ import annotations

import datetime as dt
import uuid
from zoneinfo import ZoneInfo

from .config import settings
from .store import get_store

ANSWER_BY_EMAIL = {"check_needed"}   # a reply goes to our own mailbox
SITE = {"companion": "PUBLIC_URL_COMPANION", "dating": "PUBLIC_URL_DATING"}


def _site_url(app: str) -> str:
    import os
    from . import request_context, sites
    key = request_context.site.get()
    own = sorted((sites.get(key) or {}).get("domains") or ()) if app == "companion" and key != sites.MAIN else ()
    if own:   # a website added in Admin: its own address, not the main one's
        return f"https://{own[0]}"
    return (os.environ.get(SITE.get(app, "")) or ("http://companion.localhost" if app == "companion" else "http://dating.localhost")).rstrip("/")


def _brand(app: str) -> str:
    r = get_store().get("site_settings", {"app": app}) or {}
    return r.get("brand_name") or ("Saathi" if app == "companion" else "Spark")


def _rs(paise) -> str:
    return f"₹{(paise or 0) / 100:,.0f}"


def _when(t: dt.datetime | None) -> str:
    if not t:
        return ""
    return t.astimezone(ZoneInfo(settings.app_tz)).strftime("%a %d %b %Y, %I:%M %p")


def _name(user_id) -> str:
    p = get_store().get("profiles", {"user_id": user_id}) or {}
    return p.get("display_name") or "Someone"


def render(kind: str, payload: dict, user: dict) -> tuple[str, str, str] | None:
    """Returns (subject, plain text, html) for this notification, or None to skip the email."""
    s, app = get_store(), user.get("app") or "companion"
    url, brand = _site_url(app), _brand(app)
    b = None
    if payload.get("booking_id"):
        try:
            b = s.get("bookings", {"booking_id": uuid.UUID(str(payload["booking_id"]))})
        except ValueError:
            b = None
    m = None   # subject, paragraphs, highlight, tone, button text, note, show booking details
    if b and kind.startswith("booking_"):
        from .catalogue import get as service
        act = (service(b["activity_slug"]) or {}).get("name", b["activity_slug"])
        seeker, companion = _name(b["seeker_id"]), _name(b["companion_id"])
        amount = _rs(b["amount_paise"])
        earn = _rs(b["amount_paise"] - (b.get("commission_paise") or 0))
        accept_by = min(b["created_at"] + dt.timedelta(hours=settings.booking_accept_hours), b["starts_at"])
        hrs = settings.booking_accept_hours
        t = {
            "booking_requested": (f"New booking request from {seeker}: please accept",
                [f"{seeker} would like to book you for {act}. Please accept or decline it in the app.",
                 f"If you don't answer by {_when(accept_by)}, the request is turned down automatically."],
                (earn, "you'll earn from this booking"), "info", "Accept or decline", None),
            "booking_request_sent": (f"Booking request sent to {companion}: {amount} held",
                [f"Your request for {act} has been sent to {companion}. The amount is held from your wallet; it is paid only if she accepts.",
                 f"If {companion} doesn't accept by {_when(accept_by)}, the request is turned down automatically and the money returns to your wallet."],
                (amount, "held from your wallet"), "info", "See your booking", None),
            "booking_paid": (f"Booking confirmed with {companion}",
                [f"Good news! {companion} accepted your request for {act}. The money held in your wallet has been paid and your booking is confirmed."],
                (amount, "paid from your wallet"), "success", "See your booking",
                "Meet only at the place in the booking, and use the SOS button in the app if you ever feel unsafe."),
            "booking_accepted": (f"{companion} accepted your booking",
                [f"{companion} accepted your request for {act}. Pay on the booking page to confirm it."],
                (amount, "to pay"), "success", "Pay and confirm", None),
            "booking_declined": (f"Booking request declined by {companion}",
                [f"{companion} couldn't take your request for {act}. The money held for it is back in your wallet, so you can book someone else."],
                (amount, "returned to your wallet"), "warn", "Find another companion", None),
            "booking_expired": ("Booking request turned down automatically",
                [f"{companion} didn't accept your request for {act} within {hrs} hours, so it was turned down automatically.",
                 "The money held for it is back in your wallet."],
                (amount, "returned to your wallet"), "warn", "Find another companion", None),
            "booking_expired_companion": ("A booking request expired",
                [f"The request from {seeker} for {act} wasn't answered within {hrs} hours, so it was turned down automatically.",
                 "Answer requests quickly to get more bookings, and switch off \"accepting bookings\" when you're busy."],
                None, "warn", "Open your dashboard", None),
            "booking_refunded": ("Booking cancelled: money back in your wallet",
                [f"The booking for {act} was cancelled. {_rs(payload.get('amount_paise'))} has been put back in your wallet. "
                 "You can use it for another booking or a chat."],
                (_rs(payload.get("amount_paise")), "back in your wallet"), "success", "Open your wallet", None),
            "booking_cancelled": ("A booking was cancelled",
                [f"The booking for {act} was cancelled. Any refund goes back to the wallet."], None, "warn", "See the booking", None),
            "booking_completed": ("Booking completed",
                [f"The booking for {act} is complete. Thank you! You can leave a review in the app."], None, "success", "See the booking", None),
        }
        if kind in t:
            subject, paras, hl, tone, btn, note = t[kind]
            place = "\n".join(x for x in [b.get("place_name"), b.get("place_address"),
                ", ".join(x for x in [b.get("place_city"), b.get("place_pincode")] if x)] if x)
            other = ("With", companion) if user["user_id"] == b["seeker_id"] else ("Booked by", seeker)
            facts = [other, ("Activity", act), ("When", f"{_when(b['starts_at'])} to {_when(b['ends_at']).split(', ')[-1]}"),
                     ("Where", place or "The chosen place"), ("Amount", amount)]
            if kind in ("booking_requested", "booking_request_sent"):
                facts.append(("Reply by", _when(accept_by)))
            link = (f"{url}/" if btn == "Find another companion" else f"{url}/wallet" if btn == "Open your wallet"
                    else f"{url}/my-bookings/{b['booking_id']}")
            m = (subject, paras, hl, tone, btn, note, facts, link)
    who = payload.get("name") or "The companion"
    chat_link = f"/chats/{payload['conversation_id']}" if payload.get("conversation_id") else "/chats"
    simple = {
        "chat_declined": (f"{who} couldn't take your chat right now", [f"{who} declined your chat request. Nothing was taken from your wallet. You can try again later or chat with someone else."],
                          None, "warn", "Find someone online", "/"),
        "chat_missed": (f"{who} didn't answer your chat request", [f"{who} didn't accept your chat request in time. Nothing was taken from your wallet."],
                        None, "warn", "Find someone online", "/"),
        "chat_missed_companion": (f"You missed a chat request from {who}", [f"{who} wanted to chat with you but the request ran out after a minute. Keep the app open while you're online for chat, and switch it off when you're away."],
                                  None, "warn", "Open the chat", chat_link),
        "chat_auto_offline": ("You were switched offline for chat", [f"You missed {payload.get('missed') or 3} chat requests in a row, so we switched \"Online for chat\" off. Switch it on again from your dashboard when you're ready."],
                              None, "warn", "Open your dashboard", "/"),
        "chat_ended_left": (f"Your chat with {who} ended", [f"{who} left the chat, so it was ended. The minute that was running has been given back to your wallet."],
                            (_rs(payload.get("amount_paise")), "returned to your wallet") if payload.get("amount_paise") else None,
                            "warn", "Open your wallet", "/wallet"),
        "low_balance": ("Your wallet is about to run out", ["Your paid chat has about a minute left. Recharge your wallet to keep chatting."],
                        None, "danger", "Recharge now", "/wallet"),
        "chat_ended_balance": ("Your chat ended: wallet empty", ["Your paid chat stopped because your wallet ran out. Recharge to continue where you left off."],
                               None, "danger", "Recharge now", "/wallet"),
        "wallet_recharged": ("Wallet recharged", ["Your recharge was successful. You can use it for chats and bookings."],
                             (_rs(payload.get("amount_paise")), "added to your wallet"), "success", "Open your wallet", "/wallet"),
        "payout_sent": ("Payout sent to your bank", ["Razorpay is sending your earnings (after the platform fee) to your bank account. It usually arrives within a few hours."],
                        (_rs(payload.get("amount_paise")), "sent to your bank account") if payload.get("amount_paise") else None, "success", "Open the app", "/"),
        "payout_failed": ("Your payout couldn't be sent", [f"Razorpay couldn't send your payout to your bank account ({payload.get('reason') or 'the bank refused it'}). Please check your bank details in your dashboard; we'll send it again."],
                          (_rs(payload.get("amount_paise")), "waiting to be sent") if payload.get("amount_paise") else None, "danger", "Check bank details", "/"),
        "refund_sent": ("Refund sent", ["Your refund was sent."],
                        (_rs(payload.get("amount_paise")), "refunded") if payload.get("amount_paise") else None, "success", "See your payments", "/transactions"),
        "companion_approved": ("You're approved and listed", ["Your companion profile is approved and now listed. Keep your free hours and chat rate up to date."],
                               None, "success", "Open your dashboard", "/"),
        "companion_rejected": ("Your profile wasn't approved", ["Your companion profile wasn't approved. Open the app to see what to change."],
                               None, "warn", "Open the app", "/"),
        "payment_not_found": ("We couldn't find your payment", ["Please check the payment on the booking page."], None, "warn", "Open bookings", "/my-bookings"),
        "new_match": ("You have a new match", ["Someone you liked liked you back. Say hello!"], None, "success", "See your matches", "/your-matches"),
        "new_like": ("Someone liked you", ["Open the app to see who."], None, "info", "See who", "/liked-you"),
    }
    title = payload.get("title") or "your task"
    by = payload.get("by") or "the start time"
    late = payload.get("no_answer")   # the time to answer ran out
    no_title = "Your helper didn't answer" if late else "Your helper isn't free"
    no = f"didn't answer your request for {title} in time" if late else f"can't do {title}"
    task_link = f"/my-tasks/{payload['task_id']}" if payload.get("task_id") else "/my-tasks"
    job_link = f"/my-jobs/{payload['task_id']}" if payload.get("task_id") else "/my-jobs"
    amt = (_rs(payload.get("amount_paise")), "") if payload.get("amount_paise") else None
    simple.update({
        "task_booked": (f"Booked: {title}", [f"Your booking for {title} is in. You've paid, and we hold the money while a verified helper near you accepts it. If nobody does by {by}, it all comes back."],
                        (amt[0], "held in your wallet") if amt else None, "info", "See your task", task_link),
        "task_requested": (f"Request sent: {title}", [f"We've asked your helper to do {title}. They have until {by} to accept. You've paid, and we hold the money until the job is done; if they can't do it, it all comes back to your wallet."],
                           (amt[0], "paid and held") if amt else None, "info", "See your booking", task_link),
        "task_request": (f"New request: {title}", [f"A customer picked you for {title} and has already paid. Accept or decline by {by}; after that the request goes away. Your share stays locked in your wallet until the job is done and you enter the customer's happy code."],
                         (amt[0], "you earn") if amt else None, "info", "Accept or decline", "/"),
        "task_declined": (no_title, [f"The helper you picked {no}, so the full amount is back in your wallet. Please pick another helper."],
                          (amt[0], "back in your wallet") if amt else None, "warn", "Pick another helper", "/"),
        "task_assigned": (f"Confirmed: {payload.get('name') or 'a helper'} is coming", [f"{payload.get('name') or 'A verified helper'} will do {title}. When they arrive, read out the 4-digit start code shown on your booking."],
                          None, "success", "See the start code", task_link),
        "task_helper_left": ("Your helper can't make it", [f"The helper who took {title} stepped back. Your task is open again for other helpers; your money stays held."], None, "warn", "See your task", task_link),
        "task_started": (f"Started: {title}", [f"Your helper started {title}.", "When it is finished we'll email you a happy code. Give it to your helper if you are happy with the work."], None, "info", "See your task", task_link),
        "task_done": (f"Thank you! Your happy code for {title}", [f"Thank you for using our service. {payload.get('helper') or 'Your helper'} has finished {title} and left a short report on your booking.",
                                                                  "Are you happy with the work? Then give them this happy code. They are paid only when they enter it. Not happy? Don't share the code: report a problem on the booking and we'll hold the payment while we look into it."],
                      (payload.get("code") or "On your booking", "your happy code"), "success", "Open the booking", task_link),
        "task_completed": (f"Completed: {title}", [f"Thank you! {title} is complete and the helper has been paid. How was it? Your rating helps other people pick a good helper."],
                           (amt[0], "paid") if amt else None, "success", "Rate your helper", task_link),
        "task_cancelled": (f"Cancelled: {title}", [f"{title} was cancelled. {_rs(payload.get('amount_paise'))} is back in your wallet." if payload.get("amount_paise") else f"{title} was cancelled."],
                           (amt[0], "back in your wallet") if amt else None, "warn", "Open your wallet", "/wallet"),
        "task_expired": ("No helper accepted", [f"No helper accepted {title} in time, so it was cancelled and the full amount is back in your wallet. Please try another time."],
                         (amt[0], "back in your wallet") if amt else None, "warn", "Book again", "/"),
        "task_code_reset": ("Your start code was changed", [f"Someone tried wrong start codes for {title} five times, so we made a new code. Share it only with the helper in front of you."], None, "danger", "See the new code", task_link),
        "task_paid": (f"You earned {_rs(payload.get('amount_paise'))}", [f"{title} is complete, so your share is unlocked in your wallet. Withdraw it to your bank account whenever you like."],
                      (amt[0], "added to your wallet") if amt else None, "success", "See earnings", "/wallet"),
        "task_disputed": ("A customer reported a problem", [f"The customer reported a problem with {title}. The payment is on hold; our team will contact you."], None, "warn", "Open the job", job_link),
        "task_cancelled_helper": ("A task was cancelled", [f"The customer cancelled {title}. If it was late, your share for keeping the time free is in your wallet."], None, "warn", "See your jobs", "/my-jobs"),
        "helper_approved": ("You're approved as a helper", ["Your helper profile is approved.", "Customers can't book yet. We open booking area by area, and tell you when it opens in yours. Then requests near you come to your app."] if payload.get("hiring") else ["Your helper profile is approved. Open the app to see tasks near you that match your skills."], None, "success", "Open the app" if payload.get("hiring") else "See tasks near you", "/"),
        "helper_area_open": ("Customers near you can now book", [f"Booking is open in {payload.get('district') or 'your area'}. You get a request when a customer near you needs a service you offer. The first helper to accept gets the job."], None, "success", "See tasks near you", "/"),
        "kyc_approved": ("Your ID and bank details are approved" if payload.get("bank") else "Your ID and PAN are approved", ["We checked your ID, PAN and bank account. Money you earn can now be sent to your bank." if payload.get("bank") else "We checked your ID and PAN. You don't need to add bank details: the customer pays you directly by UPI."], None, "success", "Open my helper profile", "/helper-profile"),
        "kyc_rejected": ("Please send your ID details again", [f"We couldn't accept your ID details: {payload.get('reason') or 'please check them'}", "We deleted the pictures. Please correct this and send them again from your helper profile."], None, "warn", "Send them again", "/helper-profile"),
        "police_rejected": ("Please send your police check details again", [f"We couldn't use your details for the police check: {payload.get('reason') or 'please check them'}", "We deleted the photos. Please correct this and send them again from your helper profile."], None, "warn", "Send them again", "/helper-profile"),
        "helper_rejected": ("Your helper profile wasn't approved", ["Your helper profile wasn't approved. Write to us through the Contact page if you'd like to know more."], None, "warn", "Open the app", "/helper-profile"),
    })
    simple.update({   # the happy code
        "task_happy_code_reset": ("Your happy code was changed", [f"Someone tried wrong happy codes for {title} five times, so we made a new one. Give it to your helper only if you are happy with the work."],
                                  (payload.get("code") or "On your booking", "your new happy code"), "danger", "Open the booking", task_link),
        "task_code_wanted": (f"Are you happy with {title}?", [f"Your helper finished {title} but doesn't have your happy code yet, so they can't be paid. If all is well, give them the 4-digit code on your booking. If something is wrong, report a problem there."],
                             None, "warn", "See the happy code", task_link),
        "task_code_wanted_helper": (f"Enter the happy code: {title}", [f"Your pay for {title} is still locked. Ask the customer for the 4-digit happy code from their email or booking and enter it on the job page. If you can't reach them, write to us through the Contact page."],
                                    None, "warn", "Enter the code", job_link),
    })
    simple.update({   # open jobs, places we don't serve yet, and jobs that are late
        "task_open": (f"New job near you: {title}", [f"{title} on {payload.get('when') or 'the day shown'}, {payload.get('area') or 'near you'}. The first helper to accept gets it."],
                      (amt[0], "you earn") if amt else None, "info", "See the job", "/"),
        "area_open": ("We now work in your area", [f"Good news: you can now book helpers at pincode {payload.get('pincode') or ''}."], None, "success", "Book a helper", "/"),
        "task_late": (f"Has your helper arrived? {title}", [f"The start time of {title} has passed and your helper hasn't entered the start code. If they are with you, give them the code. If nobody came, tell us on the booking and pick someone else."],
                      None, "warn", "Open the booking", task_link),
        "task_late_helper": (f"You haven't started: {title}", [f"The start time of {title} has passed. If you are there, ask for the 4-digit code and start the job. If you are on the way, call the customer now."],
                             None, "danger", "Open the job", job_link),
        "task_overdue": (f"Is it finished? {title}", [f"Your helper hasn't marked {title} as finished. If the job is done, ask them to finish it in the app. If something is wrong, report a problem on the booking."],
                         None, "warn", "Open the booking", task_link),
        "task_overdue_helper": (f"Please finish: {title}", [f"{title} should be over by now. Open the job, write a short report and mark it as finished."],
                                None, "warn", "Finish the job", job_link),
        "task_no_show": (f"You were marked as not arrived: {title}", [f"The customer told us you didn't come for {title}, so you are off this job. If that is wrong, write to us through the Contact page."],
                         None, "danger", "See your jobs", "/my-jobs"),
    })
    who = payload.get("name") or "Someone"
    to = {"family": "/family", "plans": "/regular-visits", "job": job_link}.get(payload.get("to"), task_link)
    simple.update({   # visits to a parent or another person
        "visit_sos": (f"SOS: {title}", [f"{who} pressed the SOS button during {title}. Call them now. If anyone is in danger, call 112."],
                      None, "danger", "Open the visit", to),
        "visit_concern": (f"Please read the report: {title}", [f"The helper noted something about {title} that you should know. Open the report to read it."],
                          None, "warn", "Read the report", to),
        "family_visit_started": (f"Started: {title}", [f"The helper arrived and started {title}."], None, "info", "See the visit", to),
        "family_visit_done": (f"Finished: {title}", [f"The helper finished {title} and left a report."], None, "success", "Read the report", to),
        "plan_request": (f"Regular visits: {title}", [f"A customer would like you to come every week for {title}. Accept or decline within {payload.get('hours') or 24} hours."],
                         (_rs(payload.get("amount_paise")), "for each visit") if payload.get("amount_paise") else None, "info", "Accept or decline", to),
        "plan_active": (f"Regular visits confirmed: {title}", [f"{who} accepted your regular visits for {title}. The visits of the next two weeks are in your bookings."], None, "success", "See the visits", to),
        "plan_declined": ("Your helper can't come regularly", [f"The helper you asked can't take the regular visits for {title}. You haven't paid anything. Please ask another helper."], None, "warn", "Pick another helper", to),
        "plan_paused": (f"Regular visits paused: {title}", [f"The customer paused the regular visits for {title}. The coming visits are cancelled."], None, "warn", "See your regular visits", to),
        "plan_resumed": (f"Regular visits again: {title}", [f"The customer started the regular visits for {title} again."], None, "success", "See the visits", to),
        "plan_ended": (f"Regular visits ended: {title}", [f"The regular visits for {title} were ended. The coming visits are cancelled."], None, "warn", "See your regular visits", to),
        "plan_stopped": (f"Regular visits stopped: {title}", [f"The regular visits for {title} are paused, because the helper can't take this service right now. The coming visits are cancelled."], None, "warn", "See your regular visits", to),
    })
    if payload.get("pay") == "direct":   # the customer pays the helper after the job: no wallet, nothing held or returned
        rs = _rs(payload.get("amount_paise"))
        simple.update({
            "task_booked": (f"Booked: {title}", [f"Your booking for {title} is in. We're asking verified helpers near you, and we'll tell you as soon as one accepts, at the latest by {by}. You pay nothing now: when the service is complete, you pay the helper and give them your happy code."],
                            (rs, "to pay when the service is complete"), "info", "See your booking", task_link),
            "task_requested": (f"Request sent: {title}", [f"We've asked your helper to do {title}. They have until {by} to accept. You pay nothing now: when the service is complete, you pay the helper and give them your happy code."],
                               (rs, "to pay when the service is complete"), "info", "See your booking", task_link),
            "task_request": (f"New request: {title}", [f"A customer picked you for {title}. Accept or decline by {by}; after that the request goes away. The customer pays you directly after the job."],
                             (rs, "the customer pays you") if amt else None, "info", "Accept or decline", "/"),
            "task_declined": (no_title, [f"The helper you picked {no}. You haven't paid anything. Please pick another helper."],
                              None, "warn", "Pick another helper", "/"),
            "task_helper_left": ("Your helper can't make it", [f"The helper who took {title} stepped back. Your booking is open again for other helpers."], None, "warn", "See your booking", task_link),
            "task_done": (f"Thank you! Your happy code for {title}", [f"Thank you for using our service. {payload.get('helper') or 'Your helper'} has finished {title} and left a short report on your booking.",
                                                                      f"Are you happy with the work? Pay them {rs or 'the amount on your booking'} by UPI or cash, then give them this happy code. The job is complete only when they enter it. Not happy? Don't share the code: report a problem on the booking and our team will call you."],
                          (payload.get("code") or "On your booking", "your happy code"), "success", "Open the booking", task_link),
            "task_code_wanted": (f"Is {title} done?", [f"Your helper finished {title}, but the job isn't complete yet because they don't have your happy code. If all is well and you have paid them, give them the 4-digit code on your booking. If something is wrong, report a problem there."],
                                 None, "warn", "See the happy code", task_link),
            "task_code_wanted_helper": (f"Enter the happy code: {title}", [f"{title} isn't complete yet. Collect your payment, ask the customer for the 4-digit happy code from their email or booking, and enter it on the job page. If you can't reach them, write to us through the Contact page."],
                                        None, "warn", "Enter the code", job_link),
            "task_completed": (f"Completed: {title}", [f"Thank you! {title} is complete. How was it? Your rating helps other people pick a good helper."],
                               None, "success", "Rate your helper", task_link),
            "task_cancelled": (f"Cancelled: {title}", [f"{title} was cancelled. There is nothing to pay for this booking."], None, "warn", "Book again", "/"),
            "task_expired": ("No helper accepted", [f"No helper accepted {title} in time, so it was cancelled. You haven't paid anything. Please try another time."],
                             None, "warn", "Book again", "/"),
            "task_paid": (f"Job completed: {title}", [f"{title} is confirmed as done. The customer pays you directly; if they haven't yet, write to them in the app."],
                          (rs, "from the customer") if amt else None, "success", "See the job", job_link),
            "task_disputed": ("A customer reported a problem", [f"The customer reported a problem with {title}. Our team will contact you."], None, "warn", "Open the job", job_link),
            "task_cancelled_helper": ("A task was cancelled", [f"{title} was cancelled. You don't need to go."], None, "warn", "See your jobs", "/my-jobs"),
        })
    simple.update({   # dating: photo and selfie checks
        "photo_rejected": ("Your photo wasn't approved", ["One of your photos wasn't approved, so nobody else sees it. Please use a clear photo of yourself, without phone numbers or other people's pictures."],
                           None, "warn", "Change your photos", "/profile"),
        "selfie_approved": ("You're verified", ["Your selfie matched your photos. You can like people now, and others can see you."], None, "success", "Meet people", "/"),
        "selfie_rejected": ("Please take your selfie again", ["Your selfie wasn't approved. Open your profile to see why and try again."], None, "warn", "Open your profile", "/profile"),
    })
    if kind == "check_needed":   # our team asks a helper to finish a check (booking_service/check_emails.py)
        need = " and ".join(payload.get("missing") or []) or "ID and PAN"
        own = [payload["note"]] if payload.get("note") else []
        care = "Never send your Aadhaar number, a password or a sign-in code by email."
        asks = {
            "id": ("Please complete your ID check", [f"To finish your ID check, we still need: {need}.",
                   "Open your helper profile and add a photo of your ID (Aadhaar or another ID) and of your PAN card. Both must be in the same name. If you use Aadhaar, cover the first 8 digits of the number; the page helps you do it.",
                   *own, "Our team then checks your details and tells you by email."], "Add my ID and PAN", "/helper-profile#papers"),
            "face": ("Please complete your face check", ["We need a selfie from you, so that we know the person in the profile is really you. It takes about a minute.",
                     "Open your profile, go to \"Get verified\" and press \"Start verification\". Then take a selfie in the pose you see there.",
                     *own, "Our team then looks at your selfie."], "Take my selfie", "/profile"),
            "police": ("Your police check: we do it for you", [f"{brand} does the police check for you. It is needed before you can get jobs with elders, children or pets.",
                       "You don't need to get a certificate or send us one.",
                       f"We use the details in your profile for it, so please first add what is still missing: {need}." if payload.get("missing") else "We use the details in your profile for it. Our team may call you if something is unclear.",
                       *own, "If you have a question, or you don't want this check, just reply to this email."],
                       *(("Add my ID and PAN", "/helper-profile#papers") if payload.get("missing") else ("Open my helper profile", "/helper-profile"))),
        }
        if payload.get("check") not in asks:
            return None
        subject, paras, btn, path = asks[payload["check"]]
        m = (subject, paras, None, "info", btn, care, None, url + path)
    if not m and kind in simple:
        subject, paras, hl, tone, btn, path = simple[kind]
        m = (subject, paras, hl, tone, btn, None, None, url + path)
    if not m:
        return None
    subject, paras, hl, tone, btn, note, facts, link = m
    from .email_html import layout
    greeting = f"Hi {_name(user['user_id'])},"
    html = layout(brand=brand, site_url=url, title=subject, greeting=greeting, paragraphs=paras, facts=facts,
                  highlight=hl, cta=(btn, link) if btn else None, tone=tone, note=note, preheader=paras[0])
    text = "\n\n".join([greeting, *paras]
                        + ([f"{hl[0]} {hl[1]}"] if hl else [])
                        + (["\n".join(f"{k}: {v}" for k, v in facts if v)] if facts else [])
                        + ([f"{btn}: {link}"] if btn else []) + ([note] if note else [])
                        + [f"You get this email because of activity on your {brand} account."]) + "\n"
    return f"{subject} · {brand}", text, html
