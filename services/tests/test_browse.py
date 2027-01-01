"""The public Browse helpers page: who is on it, what it tells, and the photo a helper agreed to show."""
import io
import uuid

import pytest
from PIL import Image

from booking_service import browse
from common.config import settings
from common.store import get_store
from tests.conftest import H, sign_up
from tests.test_tasks import _admin, _helper


def _id(who):
    return who["user"]["user_id"]


def _find(clients, who, **params):
    browse._cache.clear()
    rows = clients["booking_service"].get("/helpers/browse", params=params).json()["helpers"]
    return next((h for h in rows if h["helper_id"] == _id(who)), None)


def _photo(color):
    img, out = Image.new("RGB", (900, 1200), color), io.BytesIO()
    exif = Image.Exif()
    exif[0x010F] = "SecretPhone"
    img.save(out, "JPEG", exif=exif)
    return out.getvalue()


def test_the_page_shows_approved_helpers_and_nothing_private(clients):
    b, a = clients["booking_service"], _admin(clients)
    good = _helper(clients, "br-good@test.in", ["gift_wrapping", "biz_sales"], a)
    new = _helper(clients, "br-new@test.in", ["gift_wrapping", "tech_setup"], a)
    care = _helper(clients, "br-care@test.in", ["pet_sitting"], a)              # not cleared for care work
    staff = _helper(clients, "br-staff@test.in", ["biz_sales"], a)              # only for business teams
    waiting = sign_up(clients, "companion", "br-wait@test.in", "companion", "Wait")
    b.put("/helpers/me", headers=H(waiting), json={"skills": ["gift_wrapping"], "pincode": "201301"})
    get_store().update("profiles", {"user_id": uuid.UUID(_id(good))}, {"display_name": "Asha Verma"})
    get_store().update("helper_profiles", {"user_id": uuid.UUID(_id(good))}, {"rating_sum": 200, "rating_count": 40, "tasks_done": 41})
    card = _find(clients, good, q="asha")
    assert card["name"] == "Asha" and card["rating"] == 5.0 and card["ratings"] == 40 and card["photo"] is None
    assert [s["slug"] for s in card["services"]] == ["gift_wrapping"]
    assert set(card) == {"helper_id", "name", "city", "about", "photo", "rating", "ratings", "tasks_done", "checks", "services"}
    assert "price" not in str(card) and "Verma" not in str(card) and "Amity" not in str(card)
    assert not any(_find(clients, x) for x in (care, staff, waiting))

    # filters, and the best rated first
    rows = b.get("/helpers/browse?service=gift_wrapping").json()
    ids = [h["helper_id"] for h in rows["helpers"]]
    assert ids.index(_id(good)) < ids.index(_id(new)) and rows["total"] == len(ids)
    assert _find(clients, good, service="tech_setup") is None and _find(clients, new, service="tech_setup")
    city = card["city"]
    assert city in rows["cities"] and _find(clients, good, city=city, q="asha gift") and _find(clients, good, city="Nowhere") is None
    assert b.get(f"/helpers/card/{_id(good)}").json() == card
    assert b.get(f"/helpers/card/{_id(waiting)}").status_code == 404

    # suspended: gone from the page
    get_store().update("users", {"user_id": uuid.UUID(_id(good))}, {"status": "suspended"})
    assert _find(clients, good, q="asha") is None
    get_store().update("users", {"user_id": uuid.UUID(_id(good))}, {"status": "active"})
    # a test account is never shown on the live website
    get_store().update("users", {"user_id": uuid.UUID(_id(good))}, {"is_fake": True})
    production, settings.production = settings.production, True
    try:
        browse._cache.clear()
        assert not any(c["helper_id"] == _id(good) for c in browse._all())
    finally:
        settings.production = production
        browse._cache.clear()


def test_a_photo_shows_only_after_the_helper_agreed_and_our_team_looked(clients):
    b, p, a = clients["booking_service"], clients["profile_service"], _admin(clients)
    h = _helper(clients, "br-photo@test.in", ["gift_wrapping"], a)
    url, admin_url = f"/helpers/photo/{_id(h)}", f"/admin/helpers/{_id(h)}/photo"
    state = lambda: b.get("/helpers/me", headers=H(h)).json()["photo_state"]   # noqa: E731
    seen = lambda: _find(clients, h, q="br-photo")["photo"]                     # noqa: E731
    send = lambda color: p.post("/profiles/me/photos", headers=H(h), data={"position": 0}, files={"file": ("a.jpg", _photo(color), "image/jpeg")})   # noqa: E731
    assert state() == "none"
    assert send("red").status_code == 200
    assert state() == "off" and seen() is None and b.get(url).status_code == 404
    assert b.post(admin_url, headers=H(a), json={"show": True}).status_code == 409      # not without their yes
    assert b.put("/helpers/me/photo", headers=H(h), json={"show": True}).json() == {"state": "waiting"}
    assert seen() is None and b.get(url).status_code == 404
    assert b.post(admin_url, headers=H(h), json={"show": True}).status_code == 403
    row = next(r for r in b.get("/admin/helpers?status=photo", headers=H(a)).json() if r["user_id"] == _id(h))
    assert row["photo_state"] == "waiting"
    assert b.post(admin_url, headers=H(a), json={"show": True}).json() == {"state": "shown"}
    assert seen().startswith(url)
    pic = b.get(url)
    assert pic.status_code == 200 and b"SecretPhone" not in pic.content
    assert Image.open(io.BytesIO(pic.content)).size == (browse.PHOTO_WIDTH, browse.PHOTO_HEIGHT)
    # another photo is looked at again
    assert send("blue").status_code == 200
    assert state() == "waiting" and seen() is None and b.get(url).status_code == 404
    b.post(admin_url, headers=H(a), json={"show": True})
    assert b.get(url).status_code == 200
    # the helper changes their mind
    assert b.put("/helpers/me/photo", headers=H(h), json={"show": False}).json() == {"state": "off"}
    assert seen() is None and b.get(url).status_code == 404


@pytest.mark.default_features
def test_the_page_can_be_switched_off(clients):
    p, b, a = clients["profile_service"], clients["booking_service"], _admin(clients)
    from common import features
    assert b.get("/helpers/browse").status_code == 200
    clients["admin_service"].put("/admin/features", headers=H(a), json={"key": "helper_browse", "enabled": False})
    features.clear_cache()
    assert b.get("/helpers/browse").status_code == 404
    get_store().delete("feature_flags", {"app": "companion", "key": "helper_browse"})
    features.clear_cache()
