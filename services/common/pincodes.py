"""Indian pincode → state and district, from a bundled copy of the India Post directory.
No network call, so it works offline and costs nothing."""
from __future__ import annotations

import functools
import json
import os
import re

PIN_RE = re.compile(r"^[1-9]\d{5}$")
STATES_UT = None


@functools.lru_cache(maxsize=1)
def _data() -> dict:
    with open(os.path.join(os.path.dirname(__file__), "data", "pincodes.json"), encoding="utf-8") as f:
        return json.load(f)


def states() -> list[str]:
    return _data()["states"]


def lookup(pin: str) -> dict | None:
    pin = (pin or "").strip()
    if not PIN_RE.match(pin):
        return None
    d = _data()
    row = d["pincodes"].get(pin)
    if not row:
        return None
    st = [d["states"][i] for i in row[0]]
    return {"pincode": pin, "state": st[0], "states": st, "district": row[1][0] if row[1] else "", "districts": row[1]}
