import json

from tests.conftest import H, PNG, sign_up


def dating_admin(clients):
    return sign_up(clients, "dating", "admin@test.in", "member", "Admin")


def approve_photos(clients, user_id):
    p, h = clients["profile_service"], H(dating_admin(clients))
    for r in p.get("/admin/photos", headers=h).json():
        if r["user_id"] == user_id:
            assert p.post(f"/admin/photos/{user_id}/{r['photo_id']}", headers=h, json={"approve": True}).status_code == 200


def verify(clients, t):
    """The person's photo is approved, then their selfie."""
    p, h, uid = clients["profile_service"], H(dating_admin(clients)), t["user"]["user_id"]
    approve_photos(clients, uid)
    assert p.post("/verification/selfie", headers=H(t), data={"challenge": "smile"}, files={"file": ("s.png", PNG, "image/png")}).status_code == 200
    row = next(r for r in p.get("/admin/verifications", headers=h).json() if r["user_id"] == uid)
    r = p.post(f"/admin/verifications/{uid}/{row['verification_id']}", headers=h, json={"approve": True})
    assert r.status_code == 200, r.text


def setup_member(clients, email, name, gender, wants):
    t = sign_up(clients, "dating", email, "member", name, gender=gender)
    p = clients["profile_service"]
    r = p.put("/profiles/me", headers=H(t), json={"city_id": 2, "bio": "Call me 98765 43210", "activity_slugs": ["coffee_conversation", "walks"]})
    assert r.status_code == 200, r.text
    assert "[hidden]" in r.json()["bio"]
    r = p.post("/profiles/me/photos", headers=H(t), data={"position": "0"}, files={"file": ("a.png", PNG, "image/png")})
    assert r.status_code == 200, r.text
    verify(clients, t)
    clients["match_service"].put("/discovery/prefs", headers=H(t), json={"min_age": 18, "max_age": 60, "max_km": 30, "genders": [wants]})
    return t


def test_under_18_cannot_join(clients):
    a = clients["auth_service"]
    code = a.post("/auth/otp/request", json={"app": "dating", "email": "kid@test.in"}).json()["dev_code"]
    tok = a.post("/auth/otp/verify", json={"app": "dating", "email": "kid@test.in", "code": code}).json()["signup_token"]
    r = a.post("/auth/signup", json={"signup_token": tok, "date_of_birth": "2012-01-01", "gender": "male",
                                     "role": "member", "display_name": "Kid"})
    assert r.status_code == 400


def test_wrong_code_and_refresh(clients):
    a = clients["auth_service"]
    a.post("/auth/otp/request", json={"app": "dating", "email": "r@test.in"})
    assert a.post("/auth/otp/verify", json={"app": "dating", "email": "r@test.in", "code": "000000"}).status_code in (400,)
    t = sign_up(clients, "dating", "r2@test.in", "member", "R")
    r = a.post("/auth/refresh", json={"refresh_token": t["refresh_token"]})
    assert r.status_code == 200
    # the answer may never have reached the phone: the long sign-in it still has keeps working (test_sign_in_once.py)
    assert a.post("/auth/refresh", json={"refresh_token": t["refresh_token"]}).status_code == 200
    assert a.get("/auth/me", headers=H(r.json())).json()["email"] == "r2@test.in"


def test_swipe_match_chat_video(clients):
    asha = setup_member(clients, "asha@test.in", "Asha", "female", "male")
    ravi = setup_member(clients, "ravi@test.in", "Ravi", "male", "female")
    m = clients["match_service"]

    feed = m.get("/discovery/feed", headers=H(asha)).json()
    assert [c["display_name"] for c in feed["cards"]] == ["Ravi"]
    ravi_id = feed["cards"][0]["user_id"]
    asha_id = asha["user"]["user_id"]

    assert m.post("/swipes", headers=H(asha), json={"target_id": ravi_id, "direction": "like"}).json() == {"matched": False}
    assert [x["display_name"] for x in m.get("/likes", headers=H(ravi)).json()] == ["Asha"]
    r = m.post("/swipes", headers=H(ravi), json={"target_id": asha_id, "direction": "like"}).json()
    assert r["matched"] is True
    conv, match_id = r["conversation_id"], r["match_id"]
    assert m.get("/discovery/feed", headers=H(asha)).json()["cards"] == []  # already swiped

    c = clients["chat_service"]
    msg = c.post(f"/conversations/{conv}/messages", headers=H(asha), json={"body": "hi! my number is 9876543210"}).json()
    assert "[hidden]" in msg["body"] and msg["contacts_hidden"]
    lst = c.get("/conversations", headers=H(ravi)).json()
    assert lst[0]["unread_count"] == 1 and lst[0]["other_name"] == "Asha"
    c.post(f"/conversations/{conv}/share-contact", headers=H(asha), json={"share": True})
    c.post(f"/conversations/{conv}/share-contact", headers=H(ravi), json={"share": True})
    msg = c.post(f"/conversations/{conv}/messages", headers=H(ravi), json={"body": "mine is 9123456780"}).json()
    assert "9123456780" in msg["body"]
    assert len(c.get(f"/conversations/{conv}/messages", headers=H(asha)).json()) == 2

    # live delivery and call signalling over WebSocket
    with c.websocket_connect("/ws", headers={"Authorization": f"Bearer {ravi['access_token']}"}) as ws_r, \
         c.websocket_connect("/ws", headers={"Authorization": f"Bearer {asha['access_token']}"}) as ws_a:
        ws_a.send_text(json.dumps({"type": "call.offer", "conversation_id": conv, "data": {"sdp": "x"}}))
        assert "both people" in json.loads(ws_a.receive_text())["detail"]
        m.put(f"/matches/{match_id}/video-consent", headers=H(asha), json={"allowed": True})
        st = m.put(f"/matches/{match_id}/video-consent", headers=H(ravi), json={"allowed": True}).json()
        assert st["can_call"]
        ws_a.send_text(json.dumps({"type": "call.offer", "conversation_id": conv, "data": {"sdp": "x"}}))
        ev = json.loads(ws_r.receive_text())
        assert ev["type"] == "call.offer" and ev["data"] == {"sdp": "x"}
        ws_a.send_text(json.dumps({"type": "message", "conversation_id": conv, "body": "live hello"}))
        got = json.loads(ws_r.receive_text())
        assert got["type"] == "message" and got["message"]["body"] == "live hello"

    assert clients["chat_service"].get("/config/ice", headers=H(asha)).json()["iceServers"]
    # unmatch closes the chat
    assert m.delete(f"/matches/{match_id}", headers=H(ravi)).status_code == 200
    assert c.post(f"/conversations/{conv}/messages", headers=H(asha), json={"body": "hello?"}).status_code == 410
    assert m.get("/matches", headers=H(asha)).json() == []


def test_block_hides_profile(clients):
    a = setup_member(clients, "b1@test.in", "Bee", "female", "male")
    b = setup_member(clients, "b2@test.in", "Cee", "male", "female")
    p = clients["profile_service"]
    p.post("/safety/blocks", headers=H(a), json={"user_id": b["user"]["user_id"]})
    assert p.get(f"/profiles/{a['user']['user_id']}", headers=H(b)).status_code == 404
    names = [c["display_name"] for c in clients["match_service"].get("/discovery/feed", headers=H(b)).json()["cards"]]
    assert "Bee" not in names
    r = p.post("/safety/reports", headers=H(a), json={"reported_id": b["user"]["user_id"], "reason": "harassment"})
    assert r.status_code == 200
    admin = sign_up(clients, "dating", "admin@test.in", "member", "Admin")
    reps = clients["admin_service"].get("/admin/reports", headers=H(admin)).json()
    assert any(x["report_id"] == r.json()["report_id"] for x in reps)
    assert clients["admin_service"].get("/admin/reports", headers=H(a)).status_code == 403
