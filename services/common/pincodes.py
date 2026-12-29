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


@functools.lru_cache(maxsize=1)
def _by_district() -> dict:
    d, out = _data(), {}
    for pin, row in d["pincodes"].items():
        if row[1]:   # the first one, as in lookup()
            out.setdefault((d["states"][row[0][0]], row[1][0]), []).append(pin)
    return out


def of_district(state: str, district: str) -> list[str]:
    """Every pincode of a district."""
    return _by_district().get((state, district), [])


def shorten(pins) -> list[str]:
    """The same pincodes with as few entries as possible: the first 3 to 5 digits stand for all pincodes that start with
    them, used only where every one of those is in the list."""
    want, out = set(pins), []
    for size in (3, 4, 5):
        whole: dict = {}
        for p in _data()["pincodes"]:
            whole[p[:size]] = whole.get(p[:size], True) and p in want
        for start in sorted({p[:size] for p in want}):
            if whole.get(start):
                out.append(start)
                want -= {p for p in want if p.startswith(start)}
    return sorted(out + list(want))
