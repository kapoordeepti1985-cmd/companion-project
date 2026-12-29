"""HTML email layout shared by every email (sign-in codes and notices).

Email clients (Gmail, Outlook, phone apps) ignore most modern CSS, so this uses tables and inline styles only,
a 600px column that shrinks on phones, and no images or web fonts (they are often blocked). Every HTML email
is sent together with a plain-text copy for clients that don't show HTML.
"""
from __future__ import annotations

from html import escape

# accent colour, light background, text on the highlight box
TONES = {
    "info": ("#7c3aed", "#f5f3ff", "#5b21b6"),
    "success": ("#16a34a", "#f0fdf4", "#166534"),
    "warn": ("#d97706", "#fffbeb", "#92400e"),
    "danger": ("#dc2626", "#fef2f2", "#991b1b"),
}
BRAND = "#7c3aed"   # logo text colour; stays the same in every email
FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"


def _p(text: str) -> str:
    return (f'<p style="margin:0 0 14px;{FONT}font-size:15px;line-height:1.6;color:#334155;">'
            f'{escape(text).replace(chr(10), "<br>")}</p>')


def layout(*, brand: str, site_url: str, title: str, greeting: str, paragraphs: list[str],
           facts: list[tuple[str, str]] | None = None, highlight: tuple[str, str] | None = None,
           code: str | None = None, cta: tuple[str, str] | None = None, tone: str = "info",
           note: str | None = None, preheader: str = "", why: str = "") -> str:
    """Builds the whole HTML document.
    facts: rows for the details table, e.g. [("When", "Sat 27 Dec, 6:00 PM")].
    highlight: (big text, small label) shown in a coloured box, e.g. ("₹2,500", "held from your wallet").
    code: a sign-in code shown large. cta: (button text, url). note: small grey text under the button.
    why: the line at the bottom that says why this email came."""
    accent, soft, strong = TONES.get(tone, TONES["info"])
    parts = [_p(greeting)] + [_p(x) for x in paragraphs if x]
    if code:
        parts.append(
            f'<div style="margin:6px 0 18px;padding:18px;background:{soft};border-radius:12px;text-align:center;">'
            f'<div style="{FONT}font-size:34px;font-weight:700;letter-spacing:10px;color:{strong};">{escape(code)}</div></div>')
    if highlight:
        big, label = highlight
        parts.append(
            f'<div style="margin:6px 0 18px;padding:16px 18px;background:{soft};border-left:4px solid {accent};border-radius:10px;">'
            f'<div style="{FONT}font-size:26px;font-weight:700;color:{strong};">{escape(big)}</div>'
            f'<div style="{FONT}font-size:13px;color:{strong};margin-top:2px;">{escape(label)}</div></div>')
    if facts:
        rows = "".join(
            f'<tr><td style="{FONT}padding:9px 12px;font-size:13px;color:#64748b;width:34%;vertical-align:top;'
            f'border-bottom:1px solid #eef0f4;">{escape(k)}</td>'
            f'<td style="{FONT}padding:9px 12px;font-size:14px;color:#0f172a;font-weight:600;vertical-align:top;'
            f'border-bottom:1px solid #eef0f4;">{escape(v).replace(chr(10), "<br>")}</td></tr>'
            for k, v in facts if v)
        parts.append(f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
                     f'style="margin:4px 0 20px;border:1px solid #eef0f4;border-radius:10px;border-collapse:separate;">{rows}</table>')
    if cta:
        text, url = cta
        parts.append(
            f'<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 10px;"><tr>'
            f'<td style="background:{accent};border-radius:10px;">'
            f'<a href="{escape(url, quote=True)}" style="display:inline-block;padding:13px 26px;{FONT}font-size:15px;'
            f'font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;">{escape(text)}</a></td></tr></table>')
    if note:
        parts.append(f'<p style="margin:10px 0 0;{FONT}font-size:12px;line-height:1.5;color:#94a3b8;">{escape(note)}</p>')
    body = "".join(parts)
    home = escape(site_url, quote=True)
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>{escape(title)}</title></head>
<body style="margin:0;padding:0;background:#f1f5f9;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">{escape(preheader or title)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
<tr><td style="padding:0 4px 14px;{FONT}font-size:22px;font-weight:800;color:{BRAND};">
<a href="{home}" style="color:{BRAND};text-decoration:none;">{escape(brand)}</a></td></tr>
<tr><td style="background:#ffffff;border-radius:16px;border-top:5px solid {accent};padding:28px 26px;box-shadow:0 2px 10px rgba(15,23,42,.06);">
<h1 style="margin:0 0 18px;{FONT}font-size:21px;line-height:1.35;color:#0f172a;">{escape(title)}</h1>
{body}
</td></tr>
<tr><td style="padding:18px 8px;{FONT}font-size:12px;line-height:1.6;color:#94a3b8;text-align:center;">
{escape(why or f"You get this email because of activity on your {brand} account.")}<br>
<a href="{home}" style="color:#94a3b8;">{escape(site_url)}</a></td></tr>
</table></td></tr></table></body></html>"""
