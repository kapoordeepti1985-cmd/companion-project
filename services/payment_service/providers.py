"""Helpers for companion payouts to a UPI ID.

People pay only through the payment gateway (Razorpay, or the test card in test mode). Paying a UPI ID by
QR code and typing the 12-digit reference (the old "manual_upi" provider) has been removed.
"""
from __future__ import annotations

import re
from urllib.parse import quote, urlencode

UPI_RE = re.compile(r"^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$")


def upi_link(pa: str, pn: str, amount_paise: int, note: str, ref: str | None = None) -> str:
    params = {"pa": pa, "pn": pn or pa, "am": f"{amount_paise / 100:.2f}", "cu": "INR", "tn": note[:60]}
    if ref:
        params["tr"] = ref
    return "upi://pay?" + urlencode(params, quote_via=quote)
