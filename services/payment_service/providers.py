"""Payment providers. Pick one with PAYMENT_PROVIDER.

* manual_upi (default): the seeker pays your UPI ID by scanning a QR code or tapping a UPI link,
  then types the 12-digit UPI reference (UTR). You check it in your UPI or bank app and press
  Confirm on the admin screen. No gateway, no fees.
* mock: confirms as soon as a reference is entered. For local testing only.

To add a gateway later, write a class with the same three methods and register it in PROVIDERS.
"""
from __future__ import annotations

import base64
import re
from urllib.parse import quote, urlencode

from fastapi import HTTPException

from common.config import settings

UTR_RE = re.compile(r"^\d{12}$")
UPI_RE = re.compile(r"^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$")


def upi_link(pa: str, pn: str, amount_paise: int, note: str, ref: str | None = None) -> str:
    params = {"pa": pa, "pn": pn or pa, "am": f"{amount_paise / 100:.2f}", "cu": "INR", "tn": note[:60]}
    if ref:
        params["tr"] = ref
    return "upi://pay?" + urlencode(params, quote_via=quote)


def qr_svg_data_uri(text: str) -> str:
    import io

    import segno

    buf = io.BytesIO()
    segno.make(text, error="m").save(buf, kind="svg", scale=6, border=2)
    return "data:image/svg+xml;base64," + base64.b64encode(buf.getvalue()).decode()


class ManualUpi:
    name = "manual_upi"
    auto_confirm = False

    def create(self, booking_id: str, amount_paise: int) -> dict:
        if not settings.upi_id:
            raise HTTPException(503, "Payments are not set up yet: UPI_ID is empty")
        order_id = "BK" + booking_id.replace("-", "")[:16].upper()
        link = upi_link(settings.upi_id, settings.upi_payee_name, amount_paise, f"Booking {booking_id[:8]}", order_id)
        return {"provider_order_id": order_id,
                "instructions": {"method": "upi", "upi_id": settings.upi_id, "payee_name": settings.upi_payee_name,
                                 "amount_paise": amount_paise, "upi_link": link, "qr": qr_svg_data_uri(link),
                                 "steps": ["Scan the QR code or tap Pay with UPI on your phone.",
                                           "Pay the exact amount shown.",
                                           "Type the 12-digit UPI reference (UTR) from your UPI app here."]}}

    def check_reference(self, reference: str) -> str:
        reference = reference.strip()
        if not UTR_RE.match(reference):
            raise HTTPException(400, "The UPI reference (UTR) is 12 digits")
        return reference


class Mock(ManualUpi):
    name = "mock"
    auto_confirm = True

    def create(self, booking_id: str, amount_paise: int) -> dict:
        order_id = "MOCK" + booking_id.replace("-", "")[:12].upper()
        link = upi_link("test@upi", "Test payee", amount_paise, f"Booking {booking_id[:8]}", order_id)
        return {"provider_order_id": order_id,
                "instructions": {"method": "upi", "upi_id": "test@upi", "payee_name": "Test payee (mock)",
                                 "amount_paise": amount_paise, "upi_link": link, "qr": qr_svg_data_uri(link),
                                 "steps": ["Mock mode: type any 12 digits to mark this as paid."]}}


PROVIDERS = {"manual_upi": ManualUpi, "mock": Mock}


def provider():
    try:
        return PROVIDERS[settings.payment_provider]()
    except KeyError:
        raise HTTPException(500, f"Unknown PAYMENT_PROVIDER {settings.payment_provider}")
