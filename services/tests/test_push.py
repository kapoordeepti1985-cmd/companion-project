"""A new request makes the helpers' phones ring, also when the website or app is closed."""
import base64
import datetime as dt
import json
import uuid

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from booking_service import tasks as T
from common import jobs, push
from common.config import settings
from common.store import get_store
from tests.conftest import H
from tests.test_ask_nearby import _book, _off_the_front_page  # noqa: F401  (a fixture)
from tests.test_ask_nearby import PIN, _near
from tests.test_marketplace import _customer, _id
from tests.test_tasks import _admin

pytestmark = pytest.mark.default_features


class Phone:
    """A pretend browser, with its own key."""
    def __init__(self, name, host="https://fcm.googleapis.com"):
        self.key, self.auth, self.url, self.got = ec.generate_private_key(ec.SECP256R1()), b"0123456789abcdef", f"{host}/fcm/send/{name}", []
        self.pub = push._raw(self.key.public_key())

    def body(self, **more):
        return {"platform": "web", "endpoint": self.url, "p256dh": push._b64(self.pub), "auth": push._b64(self.auth), **more}

    def read(self, data):
        salt, ours = data[:16], data[21:21 + data[20]]
        shared = self.key.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ours))
        secret = push._hkdf(self.auth, shared, b"WebPush: info\0" + self.pub + ours, 32)
        cek, nonce = push._hkdf(salt, secret, b"Content-Encoding: aes128gcm\0", 16), push._hkdf(salt, secret, b"Content-Encoding: nonce\0", 12)
        return json.loads(AESGCM(cek).decrypt(nonce, data[21 + data[20]:], None).rstrip(b"\x02"))


@pytest.fixture()
def net(monkeypatch):
    """The internet: phones by address. An address nobody has answers 410, as for a browser that switched alerts off."""
    phones = {}

    def answer(r: httpx.Request):
        p = phones.get(str(r.url))
        if not p:
            return httpx.Response(410)
        p.got.append((p.read(r.content), r.headers))
        return httpx.Response(201)
    monkeypatch.setattr(push, "_transport", httpx.MockTransport(answer))
    monkeypatch.setattr(push, "_morning", lambda: None)   # day, whenever the tests run
    _work()
    yield phones
    _work()


def _old(who):
    for d in _devices(who):
        get_store().update("devices_by_user", {"user_id": d["user_id"], "push_token": d["push_token"]}, {"updated_at": T.now() - dt.timedelta(hours=1)})


def _work():
    while jobs.process_batch():
        pass


def _on(clients, who, net, name, **more):
    p = Phone(name)
    net[p.url] = p
    r = clients["chat_service"].post("/notifications/phones", headers=H(who), json=p.body(**more))
    assert r.status_code == 200, r.text
    return p


def _devices(who):
    return get_store().select("devices_by_user", {"user_id": uuid.UUID(_id(who))})


def test_encryption_is_the_standard_one():
    """The worked example of RFC 8291, section 5."""
    d = lambda s: int.from_bytes(push._unb64(s), "big")  # noqa: E731
    token = {"p": "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", "a": "BTBZMqHH6r4Tts7J_aSIgg"}
    key = ec.derive_private_key(d("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"), ec.SECP256R1())
    assert push._b64(push.encrypt(token, b"When I grow up, I want to be a watermelon", push._unb64("DGv6ra1nlYgDCS1FRnbzlw"), key)) == \
        "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"


def test_phones_ring_until_someone_accepts(clients, net):
    b, a = clients["booking_service"], _admin(clients)
    one, two, three = _near(clients, "pu-e", a, "errands", 3)
    p1, p2, p3 = _on(clients, one, net, "one"), _on(clients, two, net, "two", lang="hi"), _on(clients, three, net, "three")
    get_store().insert("service_names", {"slug": "errands", "name_hi": "बाज़ार के काम"})
    c = _customer(clients, "pu-c1@test.in")
    t = _book(clients, c, "errands").json()
    _work()
    msg, h = p1.got[0]
    assert msg["title"] == "New request: " + t["service_name"] and "₹" in msg["body"] and msg["ring"] is True and msg["tag"] == t["task_id"]
    assert PIN["errands"] not in json.dumps(msg) and "pu-c1" not in json.dumps(msg)
    assert h["urgency"] == "high" and 0 < int(h["ttl"]) <= 86400
    signed, ours = h["authorization"].removeprefix("vapid t=").split(", k=")
    assert ours == clients["chat_service"].get("/notifications/phones", headers=H(one)).json()["key"]
    public = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), push._unb64(ours))
    assert jwt.decode(signed, public, algorithms=["ES256"], audience="https://fcm.googleapis.com")["sub"]
    assert "बाज़ार के काम" in p2.got[0][0]["title"]

    assert b.post(f"/tasks/{t['task_id']}/decline", headers=H(three)).status_code == 200
    assert b.post(f"/tasks/{t['task_id']}/take", headers=H(two)).status_code == 200
    _work()
    assert [m for m, _ in p1.got[1:]] == [{"over": True, "tag": t["task_id"]}]   # stops ringing
    assert len(p2.got) == len(p3.got) == 1   # the one who took it, and the one who said no, know already


def test_nothing_rings_for_a_request_that_is_over(clients, net):
    b, a = clients["booking_service"], _admin(clients)
    one, two = _near(clients, "pu-t", a, "tech_setup", 2)
    p1, p2 = _on(clients, one, net, "t1"), _on(clients, two, net, "t2")
    c = _customer(clients, "pu-c2@test.in")
    tid = _book(clients, c, "tech_setup").json()["task_id"]
    assert b.post(f"/tasks/{tid}/take", headers=H(one)).status_code == 200   # before the alert went out
    _work()
    assert not [m for m, _ in p1.got + p2.got if not m.get("over")]
    # a request that runs out stops ringing too
    get_store().update("tasks", {"task_id": uuid.UUID(tid)}, {"status": "cancelled"})
    tid = _book(clients, c, "tech_setup").json()["task_id"]
    _work()
    p2.got.clear()
    get_store().update("tasks", {"task_id": uuid.UUID(tid)}, {"respond_by": T.now() - dt.timedelta(seconds=1)})
    T.sweep()
    _work()
    assert [m for m, _ in p2.got] == [{"over": True, "tag": tid}]


def test_at_night_it_waits_for_the_morning(clients, net, monkeypatch):
    a, s = _admin(clients), get_store()
    h = _near(clients, "pu-g", a, "gift_wrapping", 1)[0]
    p = _on(clients, h, net, "g1")
    eight = T.now() + dt.timedelta(hours=5)
    monkeypatch.setattr(push, "_morning", lambda: eight)
    _book(clients, _customer(clients, "pu-c3@test.in"), "gift_wrapping")
    _work()
    assert [m["ring"] for m, _ in p.got] == [False]   # it's there, without a sound
    later = [j for j in s.scan("jobs", limit=100000) if j["kind"] == "push.send" and j["status"] == "queued"]
    assert [j["run_after"] for j in later] == [eight]
    s.update("jobs", {"job_id": later[0]["job_id"]}, {"run_after": T.now()})
    _work()
    assert [m["ring"] for m, _ in p.got] == [False, True]


@pytest.mark.parametrize("hour, morning", [(7, "04 08"), (8, None), (21, None), (22, "05 08"), (0, "04 08")])
def test_night_hours(monkeypatch, hour, morning):
    monkeypatch.setattr(push, "now", lambda: dt.datetime(2027, 1, 4, hour, 30, tzinfo=T.TZ).astimezone(dt.timezone.utc))
    got = push._morning()
    assert (got and got.astimezone(T.TZ).strftime("%d %H")) == morning


def test_a_phone_belongs_to_who_signed_in_last(clients, net):
    ch = clients["chat_service"]
    one, two = _customer(clients, "pu-d1@test.in"), _customer(clients, "pu-d2@test.in")
    p = _on(clients, one, net, "shared")
    assert ch.post("/notifications/phones/test", headers=H(one)).json() == {"phones": 1}
    assert ch.post("/notifications/phones", headers=H(two), json=p.body()).status_code == 200
    assert not _devices(one) and len(_devices(two)) == 1
    for j in get_store().scan("jobs", limit=100000):
        if j["kind"] == "push.send" and j["status"] == "queued":
            get_store().update("jobs", {"job_id": j["job_id"]}, {"run_after": T.now()})
    _work()
    assert p.got == []   # the first person's alert no longer reaches it
    assert ch.post("/notifications/phones/remove", headers=H(two), json=p.body()).status_code == 200
    assert not _devices(two)
    for i in range(7):
        _on(clients, two, net, f"many{i}")
    assert len(_devices(two)) == push.MAX_DEVICES
    net.clear()   # alerts switched off in the browser: it is forgotten
    push.alert(_id(two), push.TEST, {})
    _work()
    assert len(_devices(two)) == push.MAX_DEVICES   # but not in its first minutes: a new one can be unknown for some seconds
    _old(two)
    push.alert(_id(two), push.TEST, {})
    _work()
    assert not _devices(two)


@pytest.mark.parametrize("url", ["https://example.com/x", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.test/x", "https://127.0.0.1/x",
                                 "https://fcm.googleapis.com:8443/x", "https://a@fcm.googleapis.com/x", "https://evilpush.apple.com.x.in/", "https://[/x", ""])
def test_only_real_browser_addresses(clients, url):
    who = _customer(clients, "pu-u@test.in")
    assert clients["chat_service"].post("/notifications/phones", headers=H(who), json={**Phone("x").body(), "endpoint": url}).status_code == 400
    assert clients["chat_service"].post("/notifications/phones", json=Phone("x").body()).status_code == 401
    assert push.allowed("https://web.push.apple.com/abc") and push.allowed("https://updates.push.services.mozilla.com/wpush/v2/x")


def test_the_android_app(clients, monkeypatch):
    ch, who, asked = clients["chat_service"], _customer(clients, "pu-a@test.in"), []
    pem = rsa.generate_private_key(65537, 2048).private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    assert ch.get("/notifications/phones", headers=H(who)).json()["android"] is False
    monkeypatch.setattr(settings, "fcm_service_account", base64.b64encode(json.dumps(
        {"project_id": "demo", "client_email": "x@demo.test", "private_key": pem}).encode()).decode())
    assert ch.get("/notifications/phones", headers=H(who)).json()["android"] is True

    def answer(r):
        if r.url.host == "oauth2.googleapis.com":
            return httpx.Response(200, json={"access_token": "tok", "expires_in": 3600})
        asked.append((str(r.url), r.headers["authorization"], json.loads(r.content)["message"]))
        return httpx.Response(404 if len(asked) > 2 else 200, json={})
    monkeypatch.setattr(push, "_transport", httpx.MockTransport(answer))
    push._google.clear()
    assert ch.post("/notifications/phones", headers=H(who), json={"platform": "android", "token": "phone-1", "lang": "hi"}).status_code == 200
    push.alert(_id(who), push.TEST, {})
    push.alert(_id(who), push.OVER, {"task_id": str(uuid.uuid4())})
    _work()
    by = sorted(asked, key=lambda x: x[2]["android"]["priority"])
    assert by[0][:2] == ("https://fcm.googleapis.com/v1/projects/demo/messages:send", "Bearer tok")
    assert by[0][2]["token"] == "phone-1" and by[0][2]["data"]["ring"] == "true" and "अलर्ट" in by[0][2]["data"]["title"]
    assert by[1][2]["android"]["priority"] == "NORMAL" and by[1][2]["data"]["over"] == "true"
    _old(who)
    push.alert(_id(who), push.TEST, {})
    _work()
    assert not _devices(who)   # the app was removed from the phone
    push._google.clear()
