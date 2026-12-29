"""Each service keeps an eye on the next one (auth on profile, profile on match, ... admin on auth), so whichever stops,
another one writes it in Admin → Error log: when it stopped answering, and when it was back."""
from __future__ import annotations

import logging
import os
import threading
import time
import uuid

from . import errorlog, internal, request_context

EVERY = 15   # seconds; two misses in a row count as down


class Neighbour:
    def __init__(self, me: str):
        names = list(internal.SERVICES)
        self.name = names[(names.index(me) + 1) % len(names)]
        self.misses, self.down_since, self.seen, self.began = 0, None, False, time.monotonic()

    def look(self) -> None:
        if internal.is_up(internal.SERVICES[self.name]):
            if self.down_since is not None:
                away = time.monotonic() - self.down_since
                self._write(f"{self.name} is answering again after {away / 60:.0f} minutes" if away >= 90
                            else f"{self.name} is answering again after {away:.0f} seconds", "warning")
            self.misses, self.down_since, self.seen = 0, None, True
            return
        self.misses += 1
        # everything starting together on a small server takes minutes: that is not a failure yet
        if self.misses >= 2 and self.down_since is None and (self.seen or time.monotonic() - self.began > 300):
            self.down_since = time.monotonic() - EVERY
            self._write(f"{self.name} is down: it does not answer. The other services go on without it", "error")

    def _write(self, message: str, level: str) -> None:
        tok = request_context.request_id.set(uuid.uuid4().hex)
        try:
            errorlog.record("server", self.name, message, f"Noticed by {request_context.service_name}", level, "CHECK", "/health", about=self.name)
        finally:
            request_context.request_id.reset(tok)


def start(me: str) -> None:
    if os.environ.get("SERVICE_WATCH", "1") == "0" or me not in internal.SERVICES:
        return
    n = Neighbour(me)

    def loop():
        while True:
            time.sleep(EVERY)
            try:
                n.look()
            except Exception:
                logging.getLogger("watch").exception("checking %s failed", n.name)
    threading.Thread(target=loop, name="watch", daemon=True).start()
