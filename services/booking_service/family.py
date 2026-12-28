"""Family sharing: a customer lets family follow the visits to one saved person (a parent, say). They see the coming
visits, who goes, the reports, wellbeing notes and photos, and can press SOS. They can't book, cancel or see prices,
start codes or the health notes. An invite is a link that works once, for 7 days."""
from __future__ import annotations

import datetime as dt
import secrets
import uuid

from fastapi import APIRouter, Depends, HTTPException

from common import features
from common.security import CurrentUser, hash_secret
from common.store import get_store
from common.web import now

from . import tasks as T

router = APIRouter()
MAX_MEMBERS, INVITE_DAYS, SHOWN = 6, 7, 10


def _members(owner_id, person_id) -> list[dict]:
    return get_store().select("care_circle", {"owner_id": owner_id, "person_id": person_id})


def follows(user_id, t: dict) -> bool:
    return bool(t.get("person_id")) and features.on("family_sharing") and bool(get_store().get("care_circle", {
        "owner_id": t["customer_id"], "person_id": t["person_id"], "member_id": user_id}))


def followers(t: dict) -> list:
    if not t.get("person_id") or not features.on("family_sharing"):
        return []
    return [m["member_id"] for m in _members(t["customer_id"], t["person_id"])]


def _drop(owner_id, person_id, member_id) -> None:
    s = get_store()
    s.delete("care_circle", {"owner_id": owner_id, "person_id": person_id, "member_id": member_id})
    s.delete("care_circle_by_member", {"member_id": member_id, "owner_id": owner_id, "person_id": person_id})


def leave_all(user_id) -> None:
    """The account is deleted for good (their own people go with care_people)."""
    for r in get_store().select("care_circle_by_member", {"member_id": user_id}):
        _drop(r["owner_id"], r["person_id"], user_id)


@router.post("/tasks/people/{person_id}/invite", dependencies=[Depends(features.needs("family_sharing"))])
def invite(person_id: uuid.UUID, user: CurrentUser = Depends(T._customer)):
    T._person(user.user_id, person_id)
    if len(_members(user.user_id, person_id)) >= MAX_MEMBERS:
        raise HTTPException(400, f"You can share with up to {MAX_MEMBERS} people")
    code, until = secrets.token_urlsafe(18), now() + dt.timedelta(days=INVITE_DAYS)
    get_store().insert("care_invites", {"code_hash": hash_secret("care:" + code), "owner_id": user.user_id,
                                        "person_id": person_id, "expires_at": until})
    return {"code": code, "expires_at": until.isoformat()}


def _invite(code: str) -> dict:
    r = get_store().get("care_invites", {"code_hash": hash_secret("care:" + code)})
    if not r or r["expires_at"] < now():
        raise HTTPException(404, "This invite was already used or is too old. Ask for a new one.")
    return r


@router.get("/tasks/invites/{code}", dependencies=[Depends(features.needs("family_sharing"))])
def see_invite(code: str, user: CurrentUser = Depends(T._customer)):
    r = _invite(code)
    owner = T._names([r["owner_id"]]).get(str(r["owner_id"])) or {}
    return {"from": owner.get("display_name") or "Someone", "person": T._person_out(T._person(r["owner_id"], r["person_id"]))["name"],
            "mine": r["owner_id"] == user.user_id}


@router.post("/tasks/invites/{code}", dependencies=[Depends(features.needs("family_sharing"))])
def accept_invite(code: str, user: CurrentUser = Depends(T._customer)):
    r, s = _invite(code), get_store()
    if r["owner_id"] == user.user_id:
        raise HTTPException(400, "This is your own invite. Send the link to someone in your family.")
    if not s.delete("care_invites", {"code_hash": r["code_hash"]}, if_={"owner_id": r["owner_id"]}):
        raise HTTPException(404, "This invite was already used or is too old. Ask for a new one.")
    row = {"owner_id": r["owner_id"], "person_id": r["person_id"], "member_id": user.user_id, "created_at": now()}
    s.insert("care_circle", row)
    s.insert("care_circle_by_member", row)
    return {"ok": True}


@router.delete("/tasks/people/{person_id}/members/{member_id}")
def remove_member(person_id: uuid.UUID, member_id: uuid.UUID, user: CurrentUser = Depends(T._customer)):
    _drop(user.user_id, person_id, member_id)
    return {"ok": True}


@router.delete("/tasks/family/{owner_id}/{person_id}")
def stop_following(owner_id: uuid.UUID, person_id: uuid.UUID, user: CurrentUser = Depends(T._customer)):
    _drop(owner_id, person_id, user.user_id)
    return {"ok": True}


def _visit(t: dict) -> dict:
    """One visit, the same for the customer and the family: no price, start code, address or health notes."""
    asg = [a for a in T._assignments(t["task_id"]) if a["status"] != "left"]
    names = T._names([a["helper_id"] for a in asg])
    live = t["status"] in T.LIVE
    return {"task_id": str(t["task_id"]), "service_slug": t["service_slug"], "service_name": t["service_name"],
            "status": t["status"], "starts_at": t["starts_at"].isoformat(), "hours": t.get("hours"), "regular": bool(t.get("plan_id")),
            "photos": T._photos(t["task_id"]), "alerts": T._alerts(t["task_id"]),
            "helpers": [{**T._trust(T._helper(a["helper_id"]), names.get(str(a["helper_id"]))), "helper_id": str(a["helper_id"]), "status": a["status"],
                         "started_at": T._iso(a.get("started_at")), "finished_at": T._iso(a.get("finished_at")),
                         "finish_note": a.get("finish_note"), "wellbeing": T._open_box(a.get("wellbeing")),
                         "phone": T._phone(a["helper_id"]) if live else None} for a in asg]}


def _person_page(owner_id, person: dict, role: str) -> dict:
    s = get_store()
    rows = (s.get("tasks", {"task_id": r["task_id"]}) for r in s.select("tasks_by_customer", {"customer_id": owner_id}, limit=500))
    rows = [t for t in rows if t and t.get("person_id") == person["person_id"]]
    coming = sorted((t for t in rows if t["status"] in ("open", "assigned", "in_progress")), key=lambda t: t["starts_at"])
    past = sorted((t for t in rows if t["status"] in ("done", "disputed", "completed")), key=lambda t: t["starts_at"], reverse=True)
    out = {"person_id": str(person["person_id"]), "owner_id": str(owner_id), "role": role,
           "name": T._person_out(person)["name"], "relation": T._person_out(person).get("relation") if role == "owner" else None,
           "coming": [_visit(t) for t in coming[:SHOWN]], "past": [_visit(t) for t in past[:SHOWN]], "members": []}
    if role == "owner":
        ms = _members(owner_id, person["person_id"])
        names = T._names([m["member_id"] for m in ms])
        out["members"] = [{"member_id": str(m["member_id"]), "name": (names.get(str(m["member_id"])) or {}).get("display_name") or "Family"} for m in ms]
    return out


@router.get("/tasks/family", dependencies=[Depends(features.needs("family_sharing"))])
def family_page(user: CurrentUser = Depends(T._customer)):
    s = get_store()
    mine = sorted(s.select("care_people", {"customer_id": user.user_id}), key=lambda r: r["created_at"])
    out = [_person_page(user.user_id, p, "owner") for p in mine]
    for r in s.select("care_circle_by_member", {"member_id": user.user_id}):
        p = s.get("care_people", {"customer_id": r["owner_id"], "person_id": r["person_id"]})
        if p:
            owner = T._names([r["owner_id"]]).get(str(r["owner_id"])) or {}
            out.append({**_person_page(r["owner_id"], p, "family"), "owner_name": owner.get("display_name") or "Family"})
    return out
