"""Service and activity catalogue, loaded from services_catalogue.json."""
from __future__ import annotations

import json
from functools import lru_cache

from .config import settings


@lru_cache(maxsize=1)
def load() -> list[dict]:
    with open(settings.services_file, encoding="utf-8") as f:
        return json.load(f)["services"]


def for_app(app: str) -> list[dict]:
    return [s for s in load() if s.get("enabled", True) and app in s["apps"]]


def get(slug: str) -> dict | None:
    for s in load():
        if s["slug"] == slug and s.get("enabled", True):
            return s
    return None
