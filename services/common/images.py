"""Photos people send us: saved again from their pixels only, so nothing hidden travels with them.

A phone writes the exact place (GPS), time and phone model into a photo. Anyone who can open the photo could read that."""
from __future__ import annotations

import io
import logging
import os

from PIL import Image, ImageOps

log = logging.getLogger("images")
FORMATS = {"jpg": "JPEG", "png": "PNG", "webp": "WEBP"}
MAX_SIDE = 2048
MAX_PIXELS = 60_000_000
HIDDEN = {"exif", "xmp", "XML:com.adobe.xmp", "Raw profile type exif", "photoshop", "comment"}
UNREADABLE = (OSError, ValueError, SyntaxError, EOFError, Image.DecompressionBombError)


def _open(src) -> Image.Image:
    img = Image.open(src, formats=tuple(FORMATS.values()))
    if img.width * img.height > MAX_PIXELS:
        raise ValueError("too large")
    return img


def _write(img: Image.Image, fmt: str) -> bytes:
    img = ImageOps.exif_transpose(img).convert("RGB")   # upright first: the note about turning it goes away too
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    img.info = {}
    out = io.BytesIO()
    img.save(out, fmt, **({} if fmt == "PNG" else {"quality": 88}))
    return out.getvalue()


def clean(data: bytes) -> tuple[bytes, str, int]:
    """(the photo without hidden details, its file ending, a fingerprint of how it looks). ValueError: not a photo."""
    try:
        img = _open(io.BytesIO(data))
        ext = next(e for e, f in FORMATS.items() if f == img.format)
        return _write(img, img.format), ext, _looks(img)
    except UNREADABLE as e:
        raise ValueError("not a photo") from e


def _looks(img: Image.Image) -> int:
    """64 bits that stay the same when a photo is saved again or made smaller (brighter than the pixel to the right?)."""
    small = ImageOps.exif_transpose(img).convert("L").resize((9, 8))
    px = small.tobytes()
    n = 0
    for y in range(8):
        for x in range(8):
            n = n << 1 | (px[y * 9 + x] > px[y * 9 + x + 1])
    return n - (1 << 64) if n >= 1 << 63 else n   # fits the database's signed number


def clean_file(path: str) -> bool:
    """A photo saved before this rule: cleaned in place. True when something was removed."""
    try:
        with _open(path) as img:
            if not (HIDDEN & set(img.info) or len(img.getexif())):
                return False
            data = _write(img, img.format)
    except UNREADABLE:
        return False
    tmp = f"{path}.{os.getpid()}.tmp"
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, path)
    return True
