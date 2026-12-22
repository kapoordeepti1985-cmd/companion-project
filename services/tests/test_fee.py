"""The platform fee shown on the website must be the fee the server takes."""
import re
from pathlib import Path

from common.config import Settings

SITE = Path(__file__).resolve().parents[2] / "web" / "companion" / "src" / "site.js"


def test_website_fee_matches_server_default(monkeypatch):
    monkeypatch.delenv("COMMISSION_PERCENT", raising=False)
    server = Settings().commission_percent
    text = SITE.read_text()
    shown = {int(x) for x in re.findall(r"commissionPct:\s*(\d+)", text) + re.findall(r"const pct = (\d+)", text)}
    assert shown == {int(server)}, f"website says {shown}%, server default is {server}%"
