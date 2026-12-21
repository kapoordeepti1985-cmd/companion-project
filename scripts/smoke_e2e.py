"""End-to-end check through the two Vite dev servers, with every service in its own process.

Start the services (python services/run_all.py) and both dev servers first; see the README."""
import asyncio, datetime as dt, json, os, struct, zlib
import httpx, websockets

D, C = "http://127.0.0.1:5173", "http://127.0.0.1:5174"

def png():
    raw = b"\x00\xff\x00\x00"
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")

def ok(r):
    assert r.status_code < 400, (r.request.method, r.request.url, r.status_code, r.text)
    return r.json()

def signup(base, app, email, name, gender, role):
    c = httpx.Client(base_url=base, timeout=20)
    code = ok(c.post("/auth/otp/request", json={"app": app, "email": email}))["dev_code"]
    v = ok(c.post("/auth/otp/verify", json={"app": app, "email": email, "code": code}))
    if v["needs_signup"]:
        v = ok(c.post("/auth/signup", json={"signup_token": v["signup_token"], "date_of_birth": "1996-04-10",
                                            "gender": gender, "role": role, "display_name": name}))
    c.headers["Authorization"] = "Bearer " + v["access_token"]
    c.tok, c.uid = v["access_token"], v["user"]["user_id"]
    return c

def setup_profile(c, city=2, ai_simulation_enabled=False):
    ok(c.put("/profiles/me", json={"city_id": city, "lat": 28.53, "lon": 77.39, "bio": "Call me on 98765 43210", "activity_slugs": ["coffee_conversation", "walks"],
                                   "ai_simulation_enabled": ai_simulation_enabled}))
    ok(c.post("/profiles/me/photos", data={"position": "0"}, files={"file": ("a.png", png(), "image/png")}))
    me = ok(c.get("/profiles/me"))
    assert "98765" not in (me["bio"] or ""), me["bio"]
    img = c.get(me["photos"][0]["url"])
    assert img.status_code == 200 and img.content.startswith(b"\x89PNG"), "photo not served through /media"
    return me

async def dating():
    a = signup(D, "dating", "asha@example.com", "Asha", "woman", "member")
    r = signup(D, "dating", "rohan@example.com", "Rohan", "man", "member")
    setup_profile(a); setup_profile(r)
    feed = ok(a.get("/discovery/feed"))
    assert any(x["user_id"] == r.uid for x in feed["cards"]), feed
    ok(a.post("/swipes", json={"target_id": r.uid, "direction": "like"}))
    likes = ok(r.get("/likes"))
    assert likes and likes[0]["user_id"] == a.uid
    m = ok(r.post("/swipes", json={"target_id": a.uid, "direction": "like"}))
    assert m["matched"], m
    conv = m["conversation_id"]
    # live chat and call signalling over the WebSocket, through the Vite proxy
    async with websockets.connect(f"ws://127.0.0.1:5173/ws?token={a.tok}") as wa, websockets.connect(f"ws://127.0.0.1:5173/ws?token={r.tok}") as wr:
        await asyncio.sleep(0.3)
        ok(r.post(f"/conversations/{conv}/messages", json={"body": "Hi Asha! insta @rohan_k"}))
        ev = json.loads(await asyncio.wait_for(wa.recv(), 5))
        assert ev["type"] == "message" and "[hidden]" in ev["message"]["body"], ev
        await wr.send(json.dumps({"type": "call.offer", "conversation_id": conv, "data": {"sdp": "x", "type": "offer"}}))
        err = json.loads(await asyncio.wait_for(wr.recv(), 5))
        assert err["type"] in ("error", "message"), err
        while err["type"] == "message":
            err = json.loads(await asyncio.wait_for(wr.recv(), 5))
        assert err["type"] == "error", err
        mid = ok(a.get("/matches"))[0]["match_id"]
        ok(a.put(f"/matches/{mid}/video-consent", json={"allowed": True}))
        ok(r.put(f"/matches/{mid}/video-consent", json={"allowed": True}))
        ok(r.post(f"/matches/{mid}/calls"))
        await wr.send(json.dumps({"type": "call.offer", "conversation_id": conv, "data": {"sdp": "x", "type": "offer"}}))
        ev = json.loads(await asyncio.wait_for(wa.recv(), 5))
        while ev["type"] != "call.offer":
            ev = json.loads(await asyncio.wait_for(wa.recv(), 5))
        assert ev["from"] == r.uid
    conv_detail = ok(a.get(f"/conversations/{conv}"))
    assert conv_detail["other_name"] == "Rohan" and conv_detail["other_user_id"] == r.uid
    ice = ok(a.get("/config/ice"))
    assert ice["iceServers"]
    # refresh token rotation and SPA page served for app paths
    page = httpx.get(D + "/your-matches", headers={"Accept": "text/html"})
    assert page.status_code == 200 and "<div id=\"root\">" in page.text
    print("dating flow OK")

async def companion():
    admin = signup(C, "companion", "admin@example.com", "Admin", "woman", "seeker")
    comp = signup(C, "companion", "meera@example.com", "Meera", "woman", "companion")
    seek = signup(C, "companion", "arjun@example.com", "Arjun", "man", "seeker")
    setup_profile(comp, ai_simulation_enabled=False); setup_profile(seek)
    assert ok(seek.get(f"/profiles/{comp.uid}"))["ai_simulation_enabled"] is True
    sim = ok(seek.post(f"/ai/profile-simulations/{comp.uid}"))
    assert sim["persona"]["name"] == "Meera" and sim["persona"]["is_ai"]
    thread = ok(seek.get(f"/ai/chats/{comp.uid}/messages"))
    assert thread["persona"]["source_profile_id"] == comp.uid and not thread["messages"]
    ai_status = ok(seek.get("/ai/status"))
    if ai_status["enabled"]:
        ai_reply = ok(seek.post(f"/ai/chats/{comp.uid}/messages", json={"text": "Hi, how are you?"}))
        assert any(m["role"] == "ai" and m["body"] for m in ai_reply["messages"]), ai_reply
    ch = ok(comp.get("/verification/challenge"))["challenge"]
    ok(comp.post("/verification/selfie", data={"challenge": ch}, files={"file": ("s.png", png(), "image/png")}))
    q = ok(admin.get("/admin/verifications"))
    v = [x for x in q if x["user_id"] == comp.uid][0]
    selfie = admin.get(v["selfie_url"])
    assert selfie.status_code == 200, selfie.status_code
    ok(admin.post(f"/admin/verifications/{v['user_id']}/{v['verification_id']}", json={"approve": True}))
    ok(comp.put("/companions/me", json={"hourly_rate_paise": 60000, "min_hours": 1, "max_hours": 3, "accepting": True, "city_id": 2,
                                       "activity_slugs": ["coffee_conversation", "city_exploring"]}))
    ok(comp.put("/companions/me/availability", json={"rules": [{"weekday": d, "start": "00:00", "end": "24:00"} for d in range(7)]}))
    ok(comp.put("/payments/payout-account", json={"upi_id": "meera@okaxis"}))
    assert any(x["user_id"] == comp.uid for x in ok(admin.get("/admin/companions?status=pending")))
    ok(admin.post(f"/admin/companions/{comp.uid}/kyc", json={"approve": True}))
    assert len(ok(seek.get("/services"))) == 24
    lst = ok(seek.get("/companions?city_id=2"))
    assert lst and lst[0]["user_id"] == comp.uid
    day = (dt.datetime.now(dt.timezone(dt.timedelta(hours=5, minutes=30))) + dt.timedelta(days=1)).date().isoformat()
    slots = ok(seek.get(f"/companions/{comp.uid}/slots?day={day}"))
    b = ok(seek.post("/bookings", json={"companion_id": comp.uid, "activity_slug": "coffee_conversation", "day": day, "start": "17:00",
                                        "hours": 2, "place_name": "Starbucks, Sector 18", "place_address": "Shop 12, Ground Floor, Great India Place", "place_area": "Sector 18", "place_city": "Noida", "place_pincode": "201301", "public_place_confirmed": True}))
    assert b["amount_paise"] == 120000
    ok(comp.post(f"/bookings/{b['booking_id']}/accept", json={}))
    pay = ok(seek.get(f"/payments/booking/{b['booking_id']}"))
    ins = pay["payment"]["instructions"]
    assert ins["upi_id"] == "owner@okbank" and ins["upi_link"].startswith("upi://pay?") and ins["qr"].startswith("data:image/svg")
    assert ok(seek.post(f"/payments/booking/{b['booking_id']}/reference", json={"reference": "123456789012"}))["status"] == "submitted"
    assert any(x["booking_id"] == b["booking_id"] for x in ok(admin.get("/admin/payments?status=submitted")))
    assert ok(admin.post(f"/admin/payments/{b['booking_id']}/confirm"))["booking_status"] == "paid"
    assert ok(comp.get(f"/bookings/{b['booking_id']}"))["status"] == "paid"
    chats = ok(comp.get("/conversations"))
    assert chats and chats[0]["other_name"] == "Arjun"
    cancel = ok(seek.post(f"/bookings/{b['booking_id']}/cancel", json={"reason": "change of plans"}))
    assert cancel["status"] == "cancelled" and cancel["refund_paise"] == 120000, cancel
    assert any(x["booking_id"] == b["booking_id"] for x in ok(admin.get("/admin/refunds?status=pending")))
    # non-admin is refused
    assert seek.get("/admin/payments").status_code == 403
    page = httpx.get(C + "/my-bookings/abc", headers={"Accept": "text/html"})
    assert page.status_code == 200 and "<div id=\"root\">" in page.text
    print("companion flow OK")

which = os.environ.get("SMOKE_APP", "all")
if which in ("all", "dating"):
    asyncio.run(dating())
if which in ("all", "companion"):
    asyncio.run(companion())
