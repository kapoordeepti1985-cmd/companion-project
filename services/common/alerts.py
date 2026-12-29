"""Emails us at once when a service stops or an error happens, and again when the service is back.

It has to work while the failing part is the database, the job queue or the service that normally sends the email, so
it uses none of them:
* every error (errorlog.record) is dropped as a small file in a folder all services share (/data/alerts);
* auth, payment and ai (the services that can reach the internet) each look there every few seconds, and whichever
  comes first sends the email itself. So one of the three is enough.
If the mail server refuses, the errors wait there, Admin → Error log says so, and they go out when it works again.

One fault is one email, not hundreds: repeats are counted and mentioned again after an hour, then every 6 hours.
All errors caused by a service that is down belong to that one outage. There is also a limit per hour and per day,
because our mailbox may only send so many emails and sign-in codes need them too.
Emails, phone numbers, codes, keys, ids and anything a person typed are left out: Admin → Error log has the details."""
from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
import uuid

from . import mailer, request_context
from .config import settings

log = logging.getLogger("alerts")

SENDERS = ("auth-service", "payment-service", "ai-service")   # they have internet (deploy/docker-compose.yml)
EVERY = 5                     # seconds between two looks
GATHER = 5                    # wait this long after the first error, so errors of the same moment share one email
AGAIN = (3600, 6 * 3600)      # the same fault goes on: mention it again after an hour, then every 6 hours
FORGET = 24 * 3600            # quiet for a day: the next time counts as new
PER_HOUR, PER_DAY = 10, 40    # emails; what does not fit waits and goes together in a later one
UPDATE_GRACE = 300            # while an update replaces the copies, a service may be away this long before an email
STARTING = 240                # everything starting together on a small server takes minutes: not a failure yet

DOWN = "down:"
WHAT = {
    "auth-service": "People can't sign in or register. People who are signed in can go on.",
    "profile-service": "Profiles and photos don't open.",
    "admin-service": "Most admin pages don't open. The website for customers and helpers is not affected.",
    "match-service": "Browsing and matches don't open.",
    "chat-service": "Chat doesn't work.",
    "booking-service": "Nobody can book, accept or complete a service.",
    "payment-service": "Wallets, memberships and payments don't open.",
    "ai-service": "AI Saathi doesn't answer.",
    "database": "Almost nothing works until it is back: pages ask people to try again.",
    "website": "The website doesn't open for anybody.",
}
_DATABASE = re.compile(r"\b(PoolTimeout|OperationalError|AdminShutdown|CannotConnectNow)\b")


def on() -> bool:
    return os.environ.get("ALERT_EMAILS", "1") != "0"


# ---------------- what may be in an email ----------------

def safe(text: str, n: int = 300) -> str:
    """An error text without anything that could be about a person, or a secret."""
    from .errorlog import scrub
    t = scrub(str(text)).strip().split("\n")[0]
    t = re.sub(r"(?i)\b(detail:|failing row|parameters?:|input_value).*", "", t)
    t = re.sub(r"\)=\(.*", ")=(…)", t)                                             # Key (name)=(what was typed)
    t = re.sub(r"\w+://\S+", "[address]", t)
    t = re.sub(r"(?<!\w)(['\"])(?![a-z_]+\1)(.*?)\1(?!\w)", "'…'", t)            # quoted: keep only plain lower-case names
    t = re.sub(r"(?i)\b(rzp|sk|pk|key|whsec|ghp|bearer|token|password|secret|otp|code)([_=:]\s*|\s+is\s+)\S+", r"\1 […]", t)
    t = re.sub(r"(?<![\w-])(?=[\w-]*\d)[\w-]{8,}(?![\w-])|\b\w{32,}\b", "[…]", t)     # ids and keys
    t = re.sub(r"\d{4,}", "[number]", t)                                            # sign-in and completion codes
    return " ".join(t.split())[:n]


def _where(detail: str | None) -> str:
    """The line of our own code that failed, from the traceback."""
    ours = [m for m in re.findall(r'File "([^"]+)", line (\d+), in', detail or "") if "site-packages" not in m[0] and "/lib/python" not in m[0]]
    if not ours:
        return ""
    return f"{'/'.join(re.split(r'[\\/]', ours[-1][0])[-2:])}, line {ours[-1][1]}"


# ---------------- reporting: every service, on every error ----------------

_lock = threading.Lock()
_recent: dict = {}      # {fault: [when it was last written, how often since]}
_memory: list = []      # when the shared folder can't be written (a full disk)


def _dir() -> str:
    return os.path.join(os.path.dirname(os.path.abspath(settings.media_dir)), "alerts")


def report(source: str, service: str, message: str, detail: str | None = None, method: str | None = None,
           path: str | None = None, request_id: str | None = None, about: str | None = None) -> None:
    """about: the part that is down, when the error is only the consequence. Quick, and never raises."""
    if not on():
        return
    try:
        from .internal import NOT_NOW
        if message == NOT_NOW:   # what the visitor was told; the reason was reported a moment before
            return
        if not about and source != "browser" and _DATABASE.search(f"{message}\n{detail or ''}"):
            about = "database"
        site = request_context.site.get()
        ev = {"service": service, "site": site, "text": safe(message), "path": f"{method or ''} {safe((path or '').split('?')[0])}".strip(),
              "where": _where(detail), "ref": str(request_id or "")[:12].strip("-"), "at": time.time()}
        if source == "browser":   # anyone can send these: no text from outside in our email, and one fault for all
            ev.update(text="A page showed an error in somebody's browser", path="", where="", ref="")
            key = f"browser:{service}:{site}"
        elif about:
            key = DOWN + about
        else:
            key = re.sub(r"\d+", "#", f"{service}:{site}:{ev['path']}:{ev['text'][:120]}")
        with _lock:   # a flood of the same error: written once a minute, with the count
            if len(_recent) > 500:
                _recent.clear()
            last = _recent.setdefault(key, [0.0, 0])
            last[1] += 1
            if time.monotonic() - last[0] < 60 and last[0]:
                return
            ev["count"], last[0], last[1] = last[1], time.monotonic(), 0
        _put({"key": key, **ev})
    except Exception:
        log.warning("could not report an error by email", exc_info=True)


def _put(ev: dict) -> None:
    try:
        os.makedirs(_dir(), exist_ok=True)
        name = os.path.join(_dir(), uuid.uuid4().hex)
        with open(name + ".tmp", "w", encoding="utf-8") as f:
            json.dump(ev, f)
        os.replace(name + ".tmp", name + ".event")
    except OSError as e:
        log.warning("the alerts folder can't be written: %s", type(e).__name__)
        with _lock:
            _memory.append(ev)
            del _memory[:-100]


# ---------------- sending: auth, payment and ai ----------------

try:
    import fcntl

    def _grab(f):
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
except ImportError:   # Windows
    import msvcrt

    def _grab(f):
        msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)


class Sender:
    def __init__(self, me: str):
        self.me, self.began = me, time.time()
        self.state: dict | None = None   # only while the folder can't be written
        self.web_seen, self.web_misses = False, 0

    # -- state shared by the three senders
    def _load(self) -> dict:
        if self.state is not None:
            return self.state
        try:
            with open(os.path.join(_dir(), "state.json"), encoding="utf-8") as f:
                s = json.load(f)
        except (OSError, ValueError):
            s = {}
        return {"faults": {}, "down": {}, "sent": [], "retry_at": 0, "tries": 0, **s}

    def _save(self, s: dict) -> None:
        name = os.path.join(_dir(), "state.json")
        try:
            os.makedirs(_dir(), exist_ok=True)
            with open(name + ".tmp", "w", encoding="utf-8") as f:
                json.dump(s, f)
            os.replace(name + ".tmp", name)
            self.state = None
        except OSError:
            self.state = s

    def look(self) -> None:
        """One round. Only one sender at a time; the lock frees itself when a sender dies."""
        try:
            os.makedirs(_dir(), exist_ok=True)
            f = open(os.path.join(_dir(), "lock"), "a+")
        except OSError:
            return self._round()
        with f:
            try:
                f.seek(0)
                _grab(f)
            except OSError:
                return   # another one is on it
            self._round()

    @staticmethod
    def _updating(t: float) -> bool:
        """deploy/server/auto-update.sh makes this file while it replaces the copies, and removes it afterwards."""
        try:
            return t - os.path.getmtime(os.path.join(_dir(), "updating")) < 1800   # an update that died can't silence us for long
        except OSError:
            return False

    def _events(self) -> tuple[list[dict], list[str]]:
        evs, files = [], []
        try:
            names = [os.path.join(_dir(), n) for n in os.listdir(_dir()) if n.endswith(".event")]
        except OSError:
            names = []
        for n in names[:500]:
            files.append(n)
            try:
                with open(n, encoding="utf-8") as f:
                    evs.append(json.load(f))
            except (OSError, ValueError):
                pass
        with _lock:
            evs += _memory
            _memory.clear()
        return sorted(evs, key=lambda e: e["at"]), files

    def _round(self) -> None:
        s, t = self._load(), time.time()
        before = json.dumps(s, sort_keys=True)
        evs, files = self._events()
        updating = self._updating(t)
        if updating:   # pages that were open notice the change of copies too
            evs = [e for e in evs if not e["key"].startswith("browser:")]
        self._look_at_website(evs, t)
        for e in evs:
            f = s["faults"].setdefault(e["key"], {"first": e["at"], "count": 0, "mailed": 0, "times": 0})
            f.update({k: e[k] for k in ("service", "site", "text", "path", "where", "ref")}, last=e["at"])
            f["count"] += e.get("count", 1)
        self._outages(s, t, updating)
        for k in [k for k, f in s["faults"].items() if not f["count"] and t - f["last"] > FORGET]:
            del s["faults"][k]
        s["sent"] = [x for x in s["sent"] if t - x < 86400]
        if json.dumps(s, sort_keys=True) != before:
            self._save(s)
        for n in files:   # only now: a sender that dies on the way loses nothing
            try:
                os.remove(n)
            except OSError:
                pass
        if t >= s["retry_at"]:
            self._mail(s, t, updating)

    def _look_at_website(self, evs: list, t: float) -> None:
        """Nobody else notices when nginx, which shows the website, is down. WEB_URL is set in docker-compose."""
        if not settings.web_url:
            return
        if self._up("website"):
            self.web_seen, self.web_misses = True, 0
            return
        self.web_misses += 1
        if self.web_misses == 4 and self.web_seen:
            evs.append({"key": DOWN + "website", "service": "website", "site": "main", "text": "The website does not answer",
                        "path": "", "where": "", "ref": "", "at": t})

    def _up(self, name: str) -> bool:
        from . import internal
        if name == "database":
            try:
                from .store import get_store
                with get_store().raw_pool.connection(timeout=3) as c:
                    c.execute("SELECT 1")
                return True
            except Exception:
                return False
        if name == "website":
            return internal.answers(settings.web_url)
        return internal.is_up(internal.SERVICES[name]) if name in internal.SERVICES else True

    def _outages(self, s: dict, t: float, updating: bool = False) -> None:
        for key in [k for k in s["faults"] if k.startswith(DOWN)]:
            f, name = s["faults"][key], key[len(DOWN):]
            if name in s["down"]:
                s["down"][name]["count"] += f["count"]
                del s["faults"][key]
            elif t - f["first"] < GATHER:
                continue
            elif not self._up(name):
                if t - self.began > STARTING or t - f["first"] > STARTING:
                    s["down"][name] = {**f, "mailed": 0, "times": 0, "back": None, "told": False}
                    del s["faults"][key]
            else:
                del s["faults"][key]
                if t - self.began > STARTING and not updating:   # it is there again already: an error like any other
                    b = s["faults"].setdefault("blip:" + name, {"mailed": 0, "times": 0, **f, "count": 0})
                    b.update({k: f[k] for k in ("service", "site", "text", "path", "where", "ref", "last")})
                    b["count"] += f["count"]
        for name, d in s["down"].items():
            if not self._up(name):
                d["back"], d["ups"] = None, 0
            else:   # twice in a row: really back
                d["ups"] = d.get("ups", 0) + 1
                d["back"] = d["back"] or t
        for name in [n for n, d in s["down"].items() if d.get("ups", 0) >= 2 and not d["told"]]:
            del s["down"][name]   # back before an email about it could leave

    # -- the email
    def _mail(self, s: dict, t: float, updating: bool = False) -> None:
        down = {n: d for n, d in s["down"].items() if not d.get("ups") and self._due(d, t)
                and not (updating and t - d["first"] < UPDATE_GRACE)}
        back = {n: d for n, d in s["down"].items() if d.get("ups", 0) >= 2 and d["told"]}
        faults = {k: f for k, f in s["faults"].items()
                  if f["count"] and not k.startswith(DOWN) and t - f["first"] >= GATHER and self._due(f, t)}
        if not (down or back or faults):
            return
        if len(s["sent"]) >= PER_DAY or len([x for x in s["sent"] if t - x < 3600]) >= PER_HOUR:
            return   # it waits, and goes together with the rest
        subject, text, html = compose(down, back, faults, t, [n for n in s["down"] if n not in back])
        try:
            mailer.send(settings.alert_email, subject, text, html)
        except Exception as e:
            s["tries"] += 1
            s["retry_at"] = t + min(60 * s["tries"], 900)
            self._save(s)
            log.warning("alert email not sent (try %s): %s", s["tries"], type(e).__name__)
            if s["tries"] == 1:
                from . import errorlog
                errorlog.record("server", self.me, f"The alert email can't be sent, so errors only show here: {type(e).__name__}",
                                None, "error", "ALERT", None, alert=False, later=True)
            return
        log.info("alert email sent: %s", subject)
        for x in (*down.values(), *faults.values()):
            x.update(mailed=t, times=x["times"] + 1, count=0, told=True)
        for n in back:
            del s["down"][n]
        s["sent"].append(t)
        s["retry_at"], s["tries"] = 0, 0
        self._save(s)

    @staticmethod
    def _due(f: dict, t: float) -> bool:
        return not f["mailed"] or t - f["mailed"] >= AGAIN[min(f["times"], len(AGAIN)) - 1]


def _for(seconds: float) -> str:
    n, unit = (seconds / 3600, "hour") if seconds >= 5400 else (seconds / 60, "minute") if seconds >= 90 else (seconds, "second")
    n = max(1, round(n))
    return f"{n} {unit}{'' if n == 1 else 's'}"


def compose(down: dict, back: dict, faults: dict, t: float, still: list[str]) -> tuple[str, str, str]:
    import datetime as dt
    from .email_html import layout
    from .notices import _when
    url = (os.environ.get("PUBLIC_URL_COMPANION") or "http://companion.localhost").rstrip("/")
    when = lambda x: _when(dt.datetime.fromtimestamp(x, dt.timezone.utc))   # noqa: E731
    heads, paragraphs, facts = [], [], []
    for n, d in down.items():
        again = d["times"] > 0
        heads.append(f"{n} is {'still ' if again else ''}down")
        paragraphs.append(f"{n} is {'still ' if again else ''}down since {when(d['first'])}. {WHAT.get(n, '')} "
                          "It is started again by itself; you get another email when it works.")
        facts += [(n, "\n".join(x for x in (d["text"], f"Noticed by {d['service']}" if d["service"] != n else "") if x))]
    for n, d in back.items():
        heads.append(f"{n} works again")
        paragraphs.append(f"{n} works again since {when(d['back'])}. It was away for {_for(d['back'] - d['first'])}.")
    shown = sorted(faults.values(), key=lambda f: -f["last"])
    for f in shown[:10]:
        times = f"At least {f['count']} times{' since the last email' if f['times'] else ''}, last" if f["count"] > 1 else "Last"
        facts.append((f["service"], "\n".join(x for x in (
            f["text"], f"On: {f['path']}" if f["path"] else "", f"In: {f['where']}" if f["where"] else "",
            f"{times} on {when(f['last'])}",
            f"Website: {f['site']}" if f["site"] != "main" else "", f"Reference: {f['ref']}" if f["ref"] else "") if x)))
    if faults:
        first = shown[0]
        heads.append(f"Error in {first['service']}: {first['text'][:90]}" if len(shown) == 1 else f"{len(shown)} different errors")
        paragraphs.append("This error happened on the website:" if len(shown) == 1 else "These errors happened on the website:")
        if len(shown) > 10:
            paragraphs.append(f"The table shows the newest 10 of {len(shown)}.")
    if still and not down:
        paragraphs.append(f"Still down: {', '.join(still)}.")
    title = "; ".join(heads)[:150]
    why = "Sent by the website itself because a service failed or came back."
    bad = bool(down or faults)
    note = ("The same error is mentioned again after an hour at the earliest. " if bad else "") \
        + "Personal details are left out here; Admin, Error log has everything."
    html = layout(brand="Saathi", site_url=url, title=title, greeting=paragraphs[0], paragraphs=paragraphs[1:], facts=facts,
                  cta=("Open the error log", url + "/admin#errors"), tone="danger" if bad else "success", note=note, why=why)
    text = "\n\n".join([*paragraphs, *(f"{k}\n{v}" for k, v in facts), f"Error log: {url}/admin#errors", note]) + "\n"
    return f"{'[Problem]' if bad else '[Solved]'} {title} · Saathi", text, html


def start(me: str) -> None:
    if not on() or me not in SENDERS or not settings.alert_email:
        return
    s = Sender(me)

    def loop():
        while True:
            time.sleep(EVERY)
            try:
                s.look()
            except Exception:
                log.warning("looking for errors to email failed", exc_info=True)
    threading.Thread(target=loop, name="alerts", daemon=True).start()
