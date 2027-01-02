"""Dating: what the audit of 2 January 2027 found. Blocking, bans, deletion, photos, matching and reports."""
import datetime as dt
import io
import json
import os
import uuid

import pytest
from PIL import Image
from starlette.websockets import WebSocketDisconnect

from common import images, jobs
from common.config import settings
from common.store import get_store
from tests.conftest import H, PNG, picture, sign_up
from tests.test_dating import approve_photos, dating_admin, verify
from tests.test_dating_safety import add_photo, member, names


def uid(t):
    return t["user"]["user_id"]


def ready(cl, email, name, city, **kw):
    t = member(cl, email, name, city=city, **kw)
    add_photo(cl, t)
    verify(cl, t)
    return t


def like(cl, a, b, direction="like", **kw):
    return cl["match_service"].post("/swipes", headers=H(a), json={"target_id": uid(b), "direction": direction, **kw})


def match(cl, a, b):
    like(cl, a, b)
    r = like(cl, b, a).json()
    assert r["matched"], r
    return r


def matches(cl, t):
    return [m["other"]["display_name"] for m in cl["match_service"].get("/matches", headers=H(t)).json()]


def block(cl, a, b):
    r = cl["profile_service"].post("/safety/blocks", headers=H(a), json={"user_id": uid(b)})
    assert r.status_code == 200, r.text


def test_the_website_sends_what_the_block_api_reads():
    here = os.path.dirname(os.path.abspath(__file__))
    path = os.path.join(here, "..", "..", "web", "shared", "Safety.jsx")
    if not os.path.exists(path):
        pytest.skip("the website's files are not here")
    with open(path, encoding="utf-8") as f:
        text = f.read()
    assert "blocked_id" not in text and text.count("'/safety/blocks', { user_id: userId }") == 2


def test_block_ends_the_match_the_chat_and_calls(clients):
    a, b = ready(clients, "k1@test.in", "Ka", 8), ready(clients, "k2@test.in", "Kb", 8)
    m, c, p = clients["match_service"], clients["chat_service"], clients["profile_service"]
    r = match(clients, a, b)
    conv, mid = r["conversation_id"], r["match_id"]
    for t in (a, b):
        m.put(f"/matches/{mid}/video-consent", headers=H(t), json={"allowed": True})
    with c.websocket_connect("/ws", headers=H(a)) as wa, c.websocket_connect("/ws", headers=H(b)) as wb:
        block(clients, a, b)
        assert json.loads(wa.receive_text())["type"] == "conversation.closed"
        assert json.loads(wb.receive_text())["type"] == "conversation.closed"
        for kind in ("call.offer", "call.ice", "typing"):
            wb.send_text(json.dumps({"type": kind, "conversation_id": conv, "data": {"sdp": "x"}}))
            assert json.loads(wb.receive_text())["detail"] == "This chat is closed"
        wa.send_text(json.dumps({"type": "message", "conversation_id": str(uuid.uuid4())}))
        assert json.loads(wa.receive_text())["detail"] == "Chat not found"      # nothing of theirs came before this
    assert matches(clients, a) == matches(clients, b) == []
    assert m.post(f"/matches/{mid}/calls", headers=H(b)).status_code == 410
    assert c.get("/conversations", headers=H(a)).json() == c.get("/conversations", headers=H(b)).json() == []
    assert [x["display_name"] for x in p.get("/safety/blocks", headers=H(a)).json()] == ["Kb"]
    p.delete(f"/safety/blocks/{uid(b)}", headers=H(a))
    assert p.get("/safety/blocks", headers=H(a)).json() == [] and matches(clients, a) == []    # the match stays ended


def test_blocked_person_cannot_like_back(clients):
    a, b = ready(clients, "j1@test.in", "Ja", 9), ready(clients, "j2@test.in", "Jb", 9)
    like(clients, a, b)
    block(clients, a, b)
    assert like(clients, b, a).status_code == 404 and like(clients, a, b).status_code == 404


def test_ban_hides_everywhere_and_active_brings_back(clients):
    a, b = ready(clients, "s1@test.in", "Sa", 10), ready(clients, "s2@test.in", "Sb", 10)
    other = ready(clients, "s3@test.in", "Sc", 10)
    match(clients, a, b)
    h, au = H(dating_admin(clients)), clients["auth_service"]
    status = lambda v: au.post(f"/admin/users/{uid(b)}/status", headers=h, json={"status": v})
    assert "Sb" in names(clients, other)
    status("banned")
    assert "Sb" not in names(clients, other) and matches(clients, a) == []
    assert like(clients, other, b).status_code == 404
    assert clients["profile_service"].get(f"/profiles/{uid(b)}", headers=H(a)).status_code == 404
    status("active")
    assert "Sb" in names(clients, other) and matches(clients, a) == ["Sb"]
    rid = clients["profile_service"].post("/safety/reports", headers=H(a), json={"reported_id": uid(b), "reason": "spam"}).json()["report_id"]
    clients["admin_service"].post(f"/admin/reports/{rid}/close", headers=h, json={"action": "suspend"})
    assert "Sb" not in names(clients, other)
    status("active")
    assert "Sb" in names(clients, other)
    assert get_store().get("profiles_by_geohash", {"app": "dating", "geohash5": get_store().get("profiles", {"user_id": uuid.UUID(uid(b))})["geohash5"],
                                                   "user_id": uuid.UUID(uid(b))})


def test_ban_closes_the_live_connection(clients):
    a, b = ready(clients, "w1@test.in", "Wa", 11), ready(clients, "w2@test.in", "Wb", 11)
    conv = match(clients, a, b)["conversation_id"]
    c = clients["chat_service"]
    with c.websocket_connect("/ws", headers=H(b)) as wb:
        clients["auth_service"].post(f"/admin/users/{uid(b)}/status", headers=H(dating_admin(clients)), json={"status": "banned"})
        with pytest.raises(WebSocketDisconnect):
            wb.send_text(json.dumps({"type": "message", "conversation_id": conv, "body": "after the ban"}))
            wb.receive_text()
    with pytest.raises(WebSocketDisconnect):
        with c.websocket_connect("/ws", headers=H(b)) as wb:
            wb.receive_text()
    assert c.get(f"/conversations/{conv}/messages", headers=H(a)).json() == []


def gps_photo(fmt):
    ex = Image.Exif()
    ex[0x8825] = {1: "N", 2: (28.0, 34.0, 12.5), 3: "E", 4: (77.0, 19.0, 30.1)}
    ex[0x0110] = "Pixel 9"
    return picture(fmt, "red", exif=ex)


@pytest.mark.parametrize("fmt", ["JPEG", "PNG", "WEBP"])
def test_photo_carries_no_place(clients, fmt):
    a, b = member(clients, "x1@test.in", "Xa"), member(clients, "x2@test.in", "Xb")
    p, data = clients["profile_service"], gps_photo(fmt)
    assert Image.open(io.BytesIO(data)).getexif().get_ifd(0x8825)
    r = p.post("/profiles/me/photos", headers=H(a), data={"position": "0"}, files={"file": ("a", data, "image/jpeg")}).json()
    approve_photos(clients, uid(a))
    got = Image.open(io.BytesIO(p.get(r["photos"][0]["url"], headers=H(b)).content))
    assert got.format == fmt and got.size == (60, 80) and not len(got.getexif()) and not images.HIDDEN & set(got.info)


def test_old_photos_are_cleaned_and_others_are_left(tmp_path):
    for fmt in ("JPEG", "PNG", "WEBP"):
        old, clean = tmp_path / f"old.{fmt}", tmp_path / f"clean.{fmt}"
        old.write_bytes(gps_photo(fmt))
        clean.write_bytes(picture(fmt))
        before = clean.read_bytes()
        assert images.clean_file(str(old)) is True and images.clean_file(str(old)) is False
        assert not len(Image.open(old).getexif())
        assert images.clean_file(str(clean)) is False and clean.read_bytes() == before
    bad = tmp_path / "bad.jpg"
    bad.write_bytes(b"\xff\xd8\xffnot a photo")
    assert images.clean_file(str(bad)) is False and bad.exists()


def test_a_file_that_is_no_photo_is_refused(clients):
    t = member(clients, "nf@test.in", "Nofoto")
    r = clients["profile_service"].post("/profiles/me/photos", headers=H(t), data={"position": "0"},
                                        files={"file": ("a.png", b"\x89PNG\r\n\x1a\n" + b"0" * 200, "image/png")})
    assert r.status_code == 400


def test_the_same_photo_on_two_accounts_is_shown_to_the_admin(clients):
    a, b = member(clients, "ph10@test.in", "First"), member(clients, "ph11@test.in", "Second")
    img = Image.linear_gradient("L").rotate(30).convert("RGB")
    for t, quality in ((a, 95), (b, 60)):
        f = io.BytesIO()
        img.save(f, "JPEG", quality=quality)
        clients["profile_service"].post("/profiles/me/photos", headers=H(t), data={"position": "0"}, files={"file": ("a.jpg", f.getvalue(), "image/jpeg")})
    rows = {r["user_id"]: r for r in clients["profile_service"].get("/admin/photos", headers=H(dating_admin(clients))).json()}
    assert rows[uid(b)]["same_photo"] == ["First"] and rows[uid(a)]["same_photo"] == ["Second"]


def test_wishes_count_both_ways(clients):
    year = dt.date.today().year
    w = ready(clients, "p1@test.in", "OnlyYoungWomen", 12)
    m = member(clients, "p2@test.in", "Man60", dob=f"{year - 60}-01-01", city=12, gender="man")
    ms = clients["match_service"]
    ms.put("/discovery/prefs", headers=H(w), json={"min_age": 25, "max_age": 35, "genders": ["woman"]})
    ms.put("/discovery/prefs", headers=H(m), json={"min_age": 18, "max_age": 60})
    assert names(clients, m) == []
    ms.put("/discovery/prefs", headers=H(w), json={"min_age": 25, "max_age": 65, "genders": ["woman", "man"]})
    assert names(clients, m) == ["OnlyYoungWomen"]


def test_second_like_sends_nothing(clients):
    a, b = ready(clients, "l1@test.in", "La", 13), ready(clients, "l2@test.in", "Lb", 13)
    m = clients["match_service"]
    for i in range(6):
        assert like(clients, a, b, ("like", "superlike", "pass")[i % 3]).json() == {"matched": False}
    notes = [n for n in get_store().select("notifications_by_user", {"user_id": uuid.UUID(uid(b))}) if n["kind"] == "new_like"]
    assert len(notes) == 1 and len(m.get("/likes", headers=H(b)).json()) == 1
    feed = m.get("/discovery/feed", headers=H(a)).json()
    assert feed["likes_left"] == 99 and feed["superlikes_left"] == 1
    assert like(clients, b, a).json()["matched"] is True and like(clients, a, b).json()["matched"] is True


def test_undo_a_pass_but_not_a_like(clients):
    a, b = ready(clients, "un1@test.in", "Una", 14), ready(clients, "un2@test.in", "Unb", 14)
    m = clients["match_service"]
    like(clients, a, b, "pass")
    assert names(clients, a) == []
    assert m.delete(f"/swipes/{uid(b)}", headers=H(a)).json() == {"undone": True} and names(clients, a) == ["Unb"]
    like(clients, a, b)
    assert m.delete(f"/swipes/{uid(b)}", headers=H(a)).json() == {"undone": False} and names(clients, a) == []


def test_discover_goes_on_after_hundreds_and_as_far_as_asked(clients):
    me = ready(clients, "f0@test.in", "Me", 15)
    s, t = get_store(), dt.datetime.now(dt.timezone.utc)
    mine = s.get("profiles", {"user_id": uuid.UUID(uid(me))})

    def add(name, dlat):
        u = uuid.uuid4()
        s.insert("users", {"user_id": u, "app": "dating", "role": "member", "email": f"{u}@t.in", "status": "active", "is_fake": True, "created_at": t})
        s.insert("profiles", {**mine, "user_id": u, "display_name": name, "lat": mine["lat"] + dlat})
        s.insert("photos_by_user", {"user_id": u, "position": 0, "photo_id": u, "storage_key": "k", "status": "approved", "created_at": t})
        return u
    for i in range(310):
        s.insert("swipes_by_swiper", {"swiper_id": mine["user_id"], "swiped_id": add(f"seen{i}", 0.0), "direction": "pass", "created_at": t})
    add("near", 0.05)
    add("far", 0.9)     # about 100 km
    assert names(clients, me) == ["near"]
    clients["match_service"].put("/discovery/prefs", headers=H(me), json={"max_km": 150})
    assert names(clients, me) == ["near", "far"]
    assert clients["match_service"].get("/discovery/feed?limit=-1", headers=H(me)).status_code == 422


def test_delete_for_good(clients):
    a, b = ready(clients, "e1@test.in", "Ea", 2), ready(clients, "e2@test.in", "Eb", 2)
    conv = match(clients, a, b)["conversation_id"]
    c, au, s, key = clients["chat_service"], clients["auth_service"], get_store(), {"user_id": uuid.UUID(uid(a))}
    c.post(f"/conversations/{conv}/messages", headers=H(a), json={"body": "my private message"})
    rid = clients["profile_service"].post("/safety/reports", headers=H(b), json={"reported_id": uid(a), "reason": "harassment"}).json()["report_id"]
    assert au.request("DELETE", "/auth/me", headers=H(a), json={}).status_code == 200
    assert matches(clients, b) == []
    h = H(dating_admin(clients))
    r = au.post(f"/admin/deletion-requests/{uid(a)}/delete", headers=h)
    assert r.status_code == 409 and "report" in r.json()["detail"]                       # the chat may be needed first
    clients["admin_service"].post(f"/admin/reports/{rid}/close", headers=h, json={"action": "dismiss"})
    assert au.post(f"/admin/deletion-requests/{uid(a)}/delete", headers=h).json() == {"deleted": True}
    assert c.get("/conversations", headers=H(b)).json() == []
    assert c.get(f"/conversations/{conv}/messages", headers=H(b)).status_code == 404
    assert s.select("swipes_by_swiper", {"swiper_id": key["user_id"]}) == [] and s.select("matches_by_user", key) == []
    # what was given at registration is kept for 180 days, as the law asks, and then goes by itself
    assert s.get("users", key)["email"] == "e1@test.in"
    with s.pool.connection() as con:
        job = con.execute("SELECT run_after - created_at AS wait FROM jobs WHERE kind = 'account.forget' ORDER BY created_at DESC LIMIT 1").fetchone()
    assert job["wait"].days in (179, 180)
    jobs.HANDLERS["account.forget"]({"user_id": uid(b)})
    assert s.get("users", {"user_id": uuid.UUID(uid(b))})["email"] == "e2@test.in"       # never an open account
    jobs.HANDLERS["account.forget"]({"user_id": uid(a)})
    u = s.get("users", key)
    assert u["email"] is u["date_of_birth"] is u["gender"] is None
    assert clients["auth_service"].post("/admin/users/search", headers=h, json={"status": "deleted"}).status_code == 200


def test_profile_fields(clients):
    a, b = member(clients, "m1@test.in", "Ma"), member(clients, "m2@test.in", "Mb")
    p = clients["profile_service"]
    put = lambda **k: p.put("/profiles/me", headers=H(a), json=k)
    assert put(display_name="Call 9876543210").status_code == 400
    assert put(job_title="insta: riya_x").json()["job_title"] == "[hidden]"
    assert put(relationship_goal="x" * 5000).status_code == 400
    assert put(relationship_goal="friends").json()["relationship_goal"] == "friends"
    assert put(bio="hello").json()["relationship_goal"] == "friends"                     # not sent: stays
    assert put(relationship_goal=None, job_title="").json()["relationship_goal"] is None  # sent empty: cleared
    assert p.get("/profiles/me", headers=H(a)).json()["job_title"] is None
    assert put(activity_slugs=["walks", "movies", "gym_partner", "coffee_conversation"]).status_code == 400
    seen = p.get(f"/profiles/{uid(a)}", headers=H(b)).json()
    assert not {"birth_year", "is_fake", "ai_simulation_enabled", "lat", "email"} & set(seen)


def test_sign_up_rules(clients, monkeypatch):
    a = clients["auth_service"]

    def token(email):
        code = a.post("/auth/otp/request", json={"app": "dating", "email": email}).json()["dev_code"]
        return a.post("/auth/otp/verify", json={"app": "dating", "email": email, "code": code}).json()["signup_token"]
    body = {"signup_token": token("new1@test.in"), "date_of_birth": "1995-05-05", "gender": "woman", "role": "member", "display_name": "New", "terms": True}
    for wrong in ({"terms": False}, {"gender": "zzz"}, {"display_name": "9876543210"}):
        assert a.post("/auth/signup", json={**body, **wrong}).status_code == 400
    r = a.post("/auth/signup", json=body)
    assert r.status_code == 200
    assert get_store().get("users", {"user_id": uuid.UUID(uid(r.json()))})["terms_accepted_at"]
    # live, nobody can join before the dating website has an address of its own
    monkeypatch.setattr(settings, "dating_open", False)
    assert a.post("/auth/otp/request", json={"app": "dating", "email": "new2@test.in"}).status_code == 403
    assert a.post("/auth/otp/request", json={"app": "companion", "email": "new2@test.in"}).status_code == 200


def test_online_status_of_members_is_private(clients):
    a = member(clients, "on1@test.in", "On")
    with clients["chat_service"].websocket_connect("/ws", headers=H(a)):
        r = clients["chat_service"].post("/chat/presence", json={"user_ids": [uid(a)]})
    assert r.json()["statuses"] == {uid(a): "offline"}


def test_reports_are_checked_limited_and_told_to_the_team(clients, monkeypatch):
    a, b = member(clients, "rp1@test.in", "Ra"), member(clients, "rp2@test.in", "Rb")
    p = clients["profile_service"]
    send = lambda who: p.post("/safety/reports", headers=H(a), json={"reported_id": who, "reason": "spam"}).status_code
    assert send(str(uuid.uuid4())) == 404 and send(uid(a)) == 400
    assert [send(uid(b)) for _ in range(21)] == [200] * 20 + [429]
    import auth_service.main as auth_main
    sent = []
    monkeypatch.setattr(settings, "contact_email", "team@test.in")
    monkeypatch.setattr(auth_main.mailer, "send", lambda *x, **k: sent.append(x))
    for what in auth_main.TEAM:
        jobs.HANDLERS["email.team"]({"app": "dating", "what": what})
    assert len(sent) == 3 and "2 hours" in sent[0][2] and "Rb" not in str(sent)


def test_pose_comes_from_the_server(clients):
    t = member(clients, "pose@test.in", "Pose")
    p, h = clients["profile_service"], H(t)
    asked = p.get("/verification/challenge", headers=h).json()["challenge"]
    p.post("/verification/selfie", headers=h, data={"challenge": "whatever I like"}, files={"file": ("s.png", PNG, "image/png")})
    row = next(r for r in p.get("/admin/verifications", headers=H(dating_admin(clients))).json() if r["user_id"] == uid(t))
    assert row["challenge"] == asked


def test_sample_people_only_while_testing(clients, monkeypatch):
    m = clients["match_service"]
    me = sign_up(clients, "dating", "explorer@test.in", "member", "Explorer", gender="woman")
    assert m.get("/discovery/feed", headers=H(me)).status_code == 409   # the website then asks for the location
    place = {"lat": 15.2993, "lon": 74.1240}
    assert clients["profile_service"].put("/profiles/me", headers=H(me), json=place).status_code == 200
    feed = lambda: m.get("/discovery/feed?limit=50", headers=H(me)).json()["cards"]
    assert feed() == []
    monkeypatch.setattr(settings, "sample_people", True)
    cards = feed()
    assert len(cards) == 10 and len(feed()) == 10   # made once
    clients["profile_service"].put("/profiles/me", headers=H(me), json={"lat": 15.33, "lon": 74.07})
    assert len(feed()) == 10   # a bit further on: still the same ten
    assert all(c["display_name"].endswith("(sample)") and not c["is_verified"] and c["km"] < 15 for c in cards)
    assert clients["profile_service"].get(cards[0]["cover_photo"].replace(settings.public_media_base, "/media"), headers=H(me)).status_code == 200
    add_photo(clients, me)
    verify(clients, me)
    assert m.post("/swipes", headers=H(me), json={"target_id": cards[0]["user_id"], "direction": "like"}).json()["matched"]
    monkeypatch.setattr(settings, "sample_people", False)   # a live website: gone, even from a copied database
    assert feed() == []


@pytest.mark.parametrize("env", [{"APP_ENV": "production"}, {"DATING_HOST": "love.example.com"}])
def test_sample_people_are_off_on_a_live_website(env, monkeypatch):
    from common.config import Settings
    monkeypatch.setenv("SAMPLE_PEOPLE", "true")
    assert Settings().sample_people
    for k, v in env.items():
        monkeypatch.setenv(k, v)
    assert not Settings().sample_people


def test_what_you_are_interested_in_decides_who_comes_first(clients):
    m, pr = clients["match_service"], clients["profile_service"]
    place = {"lat": 11.0168, "lon": 76.9558}
    def person(name, gender, lat, **kw):
        t = ready(clients, f"{name}.fit@test.in", name, 1, gender=gender)
        assert pr.put("/profiles/me", headers=H(t), json={"lat": lat, "lon": place["lon"], "activity_slugs": [], **kw}).status_code == 200
        return t
    person("Nearest", "woman", 11.02)
    person("Likeswalks", "woman", 11.05, activity_slugs=["walks"])
    person("Samegoal", "woman", 11.08, relationship_goal="friends")
    person("Both", "woman", 11.10, relationship_goal="friends", activity_slugs=["walks"])
    person("Aman", "man", 11.02, relationship_goal="friends", activity_slugs=["walks"])
    me = person("Chooser", "man", place["lat"], relationship_goal="friends", activity_slugs=["walks"])
    assert m.get("/discovery/feed", headers=H(me)).json()["asked"] is False
    prefs = m.get("/discovery/prefs", headers=H(me)).json()
    assert m.put("/discovery/prefs", headers=H(me), json={**prefs, "genders": ["woman"]}).status_code == 200
    r = m.get("/discovery/feed", headers=H(me)).json()
    assert r["asked"] is True
    assert [c["display_name"] for c in r["cards"]] == ["Both", "Samegoal", "Likeswalks", "Nearest"]
