"""Phone numbers, stored encrypted in one form: +919876543210."""
from __future__ import annotations

import re

from fastapi import HTTPException


def clean(raw: str | None) -> str | None:
    """'98765 43210', '09876543210' and '+91 98765-43210' all become '+919876543210'. Numbers from other countries
    need their + code (families abroad book for parents here). Blank gives None; anything else is refused."""
    text = re.sub(r"[\s().-]", "", raw or "")
    if not text:
        return None
    if text.startswith("00"):
        text = "+" + text[2:]
    m = re.fullmatch(r"(?:\+?91|0)?([6-9]\d{9})", text)
    if m:
        return "+91" + m.group(1)
    if re.fullmatch(r"\+(?!91)[1-9]\d{7,14}", text):
        return text
    raise HTTPException(400, "Enter a 10-digit mobile number, or a number with its country code (like +1…) if it's outside India")
