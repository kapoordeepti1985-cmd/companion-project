"""Background job queue on PostgreSQL.

enqueue(kind, payload) stores a job and returns at once. A worker thread in the service takes
jobs in batches (SELECT ... FOR UPDATE SKIP LOCKED, so several copies of a service never take the
same job), runs them, retries failures with back-off, and gives up after MAX_ATTEMPTS.
Payloads are encrypted, and cleared once the job is done.
"""
from __future__ import annotations

import json
import logging
import os
import socket
import threading
import time
import traceback
import uuid

from . import crypto, errorlog, request_context
from .config import settings
from .store import get_store
from .web import now

log = logging.getLogger("jobs")
HANDLERS: dict = {}
BATCH = int(os.environ.get("JOB_BATCH", "20"))
MAX_ATTEMPTS = 5
WORKER = f"{socket.gethostname()}:{os.getpid()}"


def handler(kind: str):
    def deco(fn):
        HANDLERS[kind] = fn
        return fn
    return deco


def enqueue(kind: str, payload: dict, after=None) -> uuid.UUID:
    """after: not before this time."""
    jid = uuid.uuid4()
    get_store().insert("jobs", {
        "job_id": jid, "kind": kind, "payload": crypto.encrypt(json.dumps(payload)), "status": "queued",
        "attempts": 0, "run_after": after or now(), "request_id": request_context.request_id.get(), "created_at": now()})
    (_wake_phones if kind.startswith("push.") else _wake).set()
    return jid


def _claim(limit: int, phones: bool | None = None) -> list[dict]:
    pool = get_store().pool
    which = "" if phones is None else "AND kind LIKE 'push.%%'" if phones else "AND kind NOT LIKE 'push.%%'"
    with pool.connection() as c, c.transaction():
        rows = c.execute(
            f"""UPDATE jobs SET status = 'running', locked_by = %s, locked_at = now(), attempts = attempts + 1
               WHERE job_id IN (SELECT job_id FROM jobs
                                WHERE status = 'queued' AND run_after <= now() {which}
                                ORDER BY run_after LIMIT %s FOR UPDATE SKIP LOCKED)
               RETURNING job_id, kind, payload, attempts, request_id""", (WORKER, limit)).fetchall()
        # jobs stuck in 'running' (a worker died) go back to the queue after 5 minutes
        c.execute("""UPDATE jobs SET status = 'queued' WHERE status = 'running' AND locked_at < now() - interval '5 minutes'""")
    return rows


def process_batch(limit: int = BATCH, phones: bool | None = None) -> int:
    """Run up to `limit` due jobs. Returns how many were taken. phones: only the alerts to phones, or only the rest."""
    rows = _claim(limit, phones)
    s = get_store()
    for j in rows:
        token = request_context.request_id.set(j["request_id"] or "-")
        try:
            fn = HANDLERS.get(j["kind"])
            if fn is None:
                raise RuntimeError(f"no handler for {j['kind']}")
            fn(json.loads(crypto.decrypt(j["payload"])))
            s.update("jobs", {"job_id": j["job_id"]}, {"status": "done", "payload": None, "done_at": now(), "last_error": None})
        except Exception as e:  # retry with back-off: 10s, 40s, 90s, 160s, then give up
            failed = j["attempts"] >= MAX_ATTEMPTS
            log.warning("job %s %s failed (try %s): %s", j["job_id"], j["kind"], j["attempts"], type(e).__name__)
            if failed or j["attempts"] == 1:   # the first time (so it is seen at once) and when it is given up
                errorlog.record("server", request_context.service_name,
                                f"Background job {j['kind']} failed{f' {MAX_ATTEMPTS} times and was given up' if failed else ', it will be tried again'}: "
                                f"{type(e).__name__}: {e}", traceback.format_exc(), "error" if failed else "warning", "JOB", j["kind"])
            s.update("jobs", {"job_id": j["job_id"]}, {
                "status": "failed" if failed else "queued", "last_error": f"{type(e).__name__}: {e}"[:300],
                "run_after": now() + _seconds(10 * j["attempts"] ** 2), "payload": None if failed else j["payload"]})
        finally:
            request_context.request_id.reset(token)
    return len(rows)


def _seconds(n):
    import datetime as dt
    return dt.timedelta(seconds=n)


_wake = threading.Event()
_wake_phones = threading.Event()
_started = False


def start_worker():
    """Start the workers once per process (each copy of the service has them): one for alerts to phones, which must never
    wait behind a row of emails, and one for the rest."""
    global _started
    if _started or os.environ.get("JOBS_WORKER", "1") == "0":
        return
    _started = True

    def loop(phones, wake):
        while True:
            try:
                from . import sites   # every website has its own database, and its own jobs
                if sum(n or 0 for n in sites.each(process_batch, phones=phones).values()) == 0:
                    wake.wait(2)   # nothing due: sleep until a new job or 2 seconds
                    wake.clear()
            except Exception:
                log.exception("job worker error")
                time.sleep(5)

    threading.Thread(target=loop, args=(False, _wake), name="job-worker", daemon=True).start()
    threading.Thread(target=loop, args=(True, _wake_phones), name="phone-worker", daemon=True).start()
