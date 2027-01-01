"""Admin → Helpers by area: where our helpers are, and opening booking there.

The website starts with hiring only (features.HIRING): every page invites helpers, and nobody can book. When a district
has enough approved helpers, the admin opens booking in it. That saves the district's pincodes as "Where we work"
(tasks.py) and brings the customer website back; everywhere else a customer is told that we aren't there yet.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from common import audit, features, kyc as common_kyc, pincodes
from common.config import settings
from common.security import CurrentUser, require_admin
from common.store import get_store
from common.web import now

from . import tasks as T

router = APIRouter()


def _place(pincode: str | None) -> tuple[str, str] | None:
    """(state, district)"""
    pin = pincodes.lookup(pincode or "")
    return (pin["state"], pin["district"]) if pin and pin["district"] else None


def _pins_by_place(h: dict) -> dict:
    """{(state, district): the pincodes there}, for every area a helper can work in."""
    out: dict = {}
    for r in T._regions(h):
        if place := _place(r["pincode"]):
            out.setdefault(place, []).append(r["pincode"])
    return out


def _active(user_id) -> bool:
    return (get_store().get("users", {"user_id": user_id}) or {}).get("status") == "active"


def _districts() -> dict:
    """{(state, district): numbers}, for every district with a helper or with people who wait for us. Test accounts don't
    count on the live website."""
    out: dict = {}

    def at(pincode):
        place = _place(pincode)
        return place and out.setdefault(place, {"approved": 0, "ready": 0, "waiting": 0, "people": 0, "services": {}, "pincodes": {}})
    items = T._services()
    helpers = [h for h in get_store().scan("helper_profiles", limit=20000) if h["status"] in ("approved", "pending") and _active(h["user_id"])]
    if settings.production:
        names = {}
        for n in range(0, len(helpers), 200):   # the profile service answers for 200 people at a time
            names.update(T._names([h["user_id"] for h in helpers[n:n + 200]]))
        helpers = [h for h in helpers if not (names.get(str(h["user_id"])) or {}).get("is_fake")]
    for h in helpers:
        does = [i["slug"] for i in items if T._can_do(h, i)]
        for pins in _pins_by_place(h).values():   # a helper counts in every district they can work in
            d = at(pins[0])
            if h["status"] == "pending":
                d["waiting"] += 1
                continue
            d["approved"] += 1
            d["ready"] += bool(does)
            for p in pins:
                d["pincodes"][p] = d["pincodes"].get(p, 0) + 1
            for slug in does:
                d["services"][slug] = d["services"].get(slug, 0) + 1
    for r in get_store().scan("area_requests", limit=20000):
        if d := at(r["pincode"]):
            d["people"] += 1
    return out


def _share_open(place: tuple[str, str], areas: list[str]) -> str:
    pins = pincodes.of_district(*place)
    n = sum(any(p.startswith(a) for a in areas) for p in pins) if areas else len(pins)
    return "all" if n and n == len(pins) else "part" if n else "none"


def _unchecked() -> int:
    """Approved while Admin → Features → "Checks before approving a helper" was off, and not checked since."""
    rows = [h for h in get_store().scan("helper_profiles", limit=20000) if h["status"] == "approved" and _active(h["user_id"])]
    ids, names = [h["user_id"] for h in rows], {}
    for n in range(0, len(ids), 200):
        names.update(T._names(ids[n:n + 200]))
    kyc = features.on("helper_kyc")
    people = [(i, names[str(i)]) for i in ids if str(i) in names and not (settings.production and names[str(i)].get("is_fake"))]
    return sum(not p.get("is_verified") or (kyc and (common_kyc.row(i) or {}).get("status") != "approved") for i, p in people)


@router.get("/admin/service-area/districts")
def districts(admin: CurrentUser = Depends(require_admin)):
    """unchecked: approved helpers in all without the selfie check or the ID and PAN check. approved: helpers our team approved. ready: those who can take at least one service today (care work also needs the
    care clearance). waiting: helpers who wait for our approval. people: customers who asked us to come."""
    hiring, areas, names = features.on(features.HIRING), T._areas(), {i["slug"]: i["name"] for i in T._services()}
    rows = [{"state": st, "district": di, **d,
             "services": sorted(({"slug": k, "name": names[k], "helpers": n} for k, n in d["services"].items()), key=lambda s: (-s["helpers"], s["name"])),
             "pincodes": [{"pincode": p, "helpers": n} for p, n in sorted(d["pincodes"].items())],
             "open": "none" if hiring else _share_open((st, di), areas)}
            for (st, di), d in _districts().items()]
    rows.sort(key=lambda r: (-r["ready"], -r["approved"], -r["waiting"], -r["people"], r["district"]))
    return {"hiring": hiring, "everywhere": not hiring and not areas, "unchecked": _unchecked(), "districts": rows}


def _tell_helpers(places: set) -> None:
    """The approved helpers of districts where booking just opened."""
    for h in get_store().scan("helper_profiles", limit=20000):
        mine = sorted(di for st, di in places & set(_pins_by_place(h)))
        if mine and h["status"] == "approved" and _active(h["user_id"]):
            T._notify(h["user_id"], "helper_area_open", {"district": " and ".join(mine)})


class District(BaseModel):
    state: str = Field(max_length=80)
    district: str = Field(max_length=80)


class LaunchIn(BaseModel):
    open: bool                                              # False: back to hiring only
    districts: list[District] = Field([], max_length=40)    # where booking opens; the others are closed


@router.put("/admin/service-area/launch")
def launch(body: LaunchIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    """Open booking in these districts only, or close it everywhere and hire helpers again. Bookings already made go on."""
    pins: list[str] = []
    if body.open:
        if not body.districts:
            raise HTTPException(400, "Choose at least one area")
        found = _districts()
        for d in body.districts:
            if not (found.get((d.state, d.district)) or {}).get("ready"):
                raise HTTPException(409, f"No approved helper in {d.district} can take a booking yet. Approve helpers there first.")
            pins += pincodes.of_district(d.state, d.district)
    before = set() if features.on(features.HIRING) else {(d.state, d.district) for d in body.districts if _share_open((d.state, d.district), T._areas()) == "all"}
    audit.record(admin, "tasks.launch", "app", T.APP, {"open": body.open, "districts": [f"{d.district}, {d.state}" for d in body.districts]}, request)
    if body.open:   # the areas first: booking must never be open everywhere in between
        T.save_areas(pincodes.shorten(pins), admin)
    get_store().insert("feature_flags", {"app": T.APP, "key": features.HIRING, "enabled": not body.open,
                                         "updated_by": admin.user_id, "updated_at": now()})
    features.clear_cache()
    if body.open:
        T.tell_waiting()
        _tell_helpers({(d.state, d.district) for d in body.districts} - before)
    return districts(admin)
