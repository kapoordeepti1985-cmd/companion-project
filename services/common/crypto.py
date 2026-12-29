"""Encrypts personal details before they are stored (addresses, GSTINs).

Set DATA_ENCRYPTION_KEY in .env (any long random string). Without it, on a developer's
laptop only, a key is derived from JWT_SECRET. Values already stored as plain text are
still read correctly, and are encrypted the next time they are saved.
"""
from __future__ import annotations

import base64
import hashlib
import hmac

from cryptography.fernet import Fernet, InvalidToken

from .config import settings

PREFIX = "enc:v1:"
_fernet: Fernet | None = None


def _f() -> Fernet:
    global _fernet
    if _fernet is None:
        secret = settings.data_encryption_key or ("derived:" + settings.jwt_secret)
        _fernet = Fernet(base64.urlsafe_b64encode(hashlib.sha256(secret.encode()).digest()))
    return _fernet


def fingerprint(text: str) -> str:
    """The same text always gives the same value, which can't be turned back without the key: for finding repeats."""
    secret = settings.data_encryption_key or ("derived:" + settings.jwt_secret)
    return hmac.new(secret.encode(), b"fingerprint:" + text.encode(), hashlib.sha256).hexdigest()


def encrypt(text: str | None) -> str | None:
    if not text:
        return text
    return PREFIX + _f().encrypt(text.encode()).decode()


def decrypt(value: str | None) -> str | None:
    if not value or not value.startswith(PREFIX):
        return value
    try:
        return _f().decrypt(value[len(PREFIX):].encode()).decode()
    except InvalidToken:
        return "[cannot decrypt: check DATA_ENCRYPTION_KEY]"


def encrypt_bytes(data: bytes) -> bytes:
    """For files (ID pictures)."""
    return _f().encrypt(data)


def decrypt_bytes(data: bytes) -> bytes:
    return _f().decrypt(data)
