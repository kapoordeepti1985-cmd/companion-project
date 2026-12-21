"""Hides phone numbers, emails and chat-app handles typed into bios and early chats."""
from __future__ import annotations

import re

_PHONE = re.compile(r"(?:\+?91[\s-]*)?(?:\d[\s.-]*){10,}")
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
_HANDLE = re.compile(r"(?i)\b(?:whatsapp|whats app|insta(?:gram)?|telegram|snap(?:chat)?|wa\.me)\b[:\s]*@?[\w.]*")
_AT = re.compile(r"(?<!\w)@[A-Za-z0-9_.]{3,}")


def mask_contacts(text: str) -> tuple[str, bool]:
    """Returns the text with contact details replaced, and whether anything was replaced."""
    original = text
    for rx in (_EMAIL, _PHONE, _HANDLE, _AT):
        text = rx.sub("[hidden]", text)
    return text, text != original
