"""Writes netlify.toml for the Saathi website on Netlify, with the API on Railway.

    python deploy/netlify/make_netlify_toml.py https://<your-app>.up.railway.app > netlify.toml

Netlify serves the built pages and passes every API path on to the backend (same map as web/proxy.js, so the
two never drift; tests/test_routing.py checks it). Each passed-on request is signed with EDGE_SIGN_SECRET (set
the same value in Netlify and Railway), so the backend can trust Netlify's "real visitor address" header.
The live-chat socket can't go through Netlify: browsers open it on the backend directly (WS_PUBLIC_URL).
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


# proxy.js rules like ^/admin/(payments|...) also match longer names such as /admin/payments-all; Netlify
# matches whole path parts only, so those are listed here (tests/test_routing.py says when one is missing).
EXTRA = ["/admin/payments-all"]


def rules() -> list[tuple[str, str]]:
    """(Netlify pattern, "page" | "api") in the order Netlify tries them. A Netlify "/x/*" also catches "/x"
    itself, while proxy.js "^/x/" doesn't (e.g. /wallet is a page, /wallet/me the API), so those bare
    addresses are sent to the page first."""
    api = api_paths()
    pages = [p[:-2] for p in api if p.endswith("/*") and p[:-2] not in api]
    return [(p, "page") for p in pages] + [(p, "api") for p in api]


def api_paths() -> list[str]:
    """Netlify path patterns ("/x" or "/x/*") for every API rule in web/proxy.js, in order."""
    text = (ROOT / "web" / "proxy.js").read_text()
    out = []
    for pat in re.findall(r"'(\^[^']+)'\s*:\s*svc\(", text):
        pat = pat.replace("\\\\", "\\")[1:]                    # drop ^
        if pat == "/ws":
            continue                                           # sockets go straight to the backend
        pat = re.sub(r"\(/\|\$\|\\\?\)$", "", pat)              # trailing (/|$|\?) = whole path segment
        m = re.search(r"\(([^)]*)\)", pat)
        names = m.group(1).split("|") if m else [""]
        for n in names:
            p = pat[:m.start()] + n + pat[m.end():] if m else pat
            if p.endswith("/"):
                out.append(p + "*")
            else:
                out += [p, p + "/*"]
    for p in EXTRA:
        out += [p, p + "/*"]
    return out


def headers_csp_and_more() -> list[tuple[str, str]]:
    text = (ROOT / "deploy" / "security_headers.conf").read_text()
    hs = re.findall(r'^add_header\s+(\S+)\s+"(.*)"\s+always;', text, re.M)
    hs.append(("Strict-Transport-Security", "max-age=31536000; includeSubDomains"))
    return hs


def toml(backend: str) -> str:
    backend = backend.rstrip("/")
    lines = [
        "# Made by deploy/netlify/make_netlify_toml.py; run it again (don't edit by hand) when API routes change.",
        "[build]",
        '  base = "web"',
        '  command = "npm run build:companion"',
        '  publish = "dist/companion"',
        "",
        "[build.environment]",
        '  NODE_VERSION = "20"',
        "",
    ]
    for p, kind in rules():
        if kind == "page":
            lines += ["[[redirects]]", f'  from = "{p}"', '  to = "/index.html"', "  status = 200", "  force = true", ""]
            continue
        to = backend + (p[:-1] + ":splat" if p.endswith("*") else p)
        lines += ["[[redirects]]", f'  from = "{p}"', f'  to = "{to}"', "  status = 200", "  force = true",
                  '  signed = "EDGE_SIGN_SECRET"', ""]
    lines += ["# every other address is a page of the website", "[[redirects]]", '  from = "/*"',
              '  to = "/index.html"', "  status = 200", "", "[[headers]]", '  for = "/*"', "  [headers.values]"]
    lines += [f'    {k} = "{v}"' for k, v in headers_csp_and_more()]
    lines += ["", "[[headers]]", '  for = "/assets/*"', "  [headers.values]",
              '    Cache-Control = "public, max-age=31536000, immutable"', ""]
    return "\n".join(lines)


if __name__ == "__main__":
    if len(sys.argv) != 2 or not sys.argv[1].startswith("https://"):
        sys.exit("usage: make_netlify_toml.py https://<backend address>")
    sys.stdout.write(toml(sys.argv[1]))
