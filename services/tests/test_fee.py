"""The platform fee shown on the website must be the fee the server takes."""
import re
from pathlib import Path

from common.config import Settings

SITE = Path(__file__).resolve().parents[2] / "web" / "companion" / "src" / "site.js"


def test_website_fee_matches_server_default(monkeypatch):
    monkeypatch.delenv("COMMISSION_PERCENT", raising=False)
    server = Settings().commission_percent
    text = SITE.read_text()
    shown = re.findall(r"const PLATFORM_FEE_PCT = (\d+)", text)
    assert shown == [str(int(server))], f"website says {shown}%, server default is {server}%"
    assert "commissionPct: PLATFORM_FEE_PCT" in text and "const pct = PLATFORM_FEE_PCT" in text   # one number, used everywhere
