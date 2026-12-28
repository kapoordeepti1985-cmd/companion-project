#!/usr/bin/env bash
# Saves the Gmail App password that sends sign-in codes, then restarts the parts that use it. Run on the server:
#   bash deploy/server/set-mail-password.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
read -rsp "Paste the 16-letter Gmail App password (it stays hidden), then press Enter: " P; echo
P=${P//[^a-zA-Z]/}   # Google shows it with spaces, and copies them as special characters
if ! [[ "$P" =~ ^[a-zA-Z]{16}$ ]]; then
  echo "That isn't 16 letters, so nothing was changed. Run this again."; exit 1
fi
get() { grep "^$1=" .env | tail -1 | cut -d= -f2-; }
echo "Checking it with the mail server and sending a test email to $(get SMTP_USER)..."
if ! printf '%s' "$P" | SMTP_HOST=$(get SMTP_HOST) SMTP_PORT=$(get SMTP_PORT) SMTP_USER=$(get SMTP_USER) SMTP_FROM=$(get SMTP_FROM) \
  python3 -c '
import os, smtplib, ssl, sys
from email.message import EmailMessage
e = os.environ
m = EmailMessage()
m["From"], m["To"], m["Subject"] = e["SMTP_FROM"], e["SMTP_USER"], "Saathi test: sign-in emails work"
m.set_content("The website can now send sign-in codes from this address.\n")
try:
    with smtplib.SMTP(e["SMTP_HOST"], int(e["SMTP_PORT"]), timeout=20) as s:
        s.starttls(context=ssl.create_default_context())
        s.login(e["SMTP_USER"], sys.stdin.read())
        s.send_message(m)
except smtplib.SMTPAuthenticationError:
    sys.exit("Gmail refused this password. Make a new App password in the same Gmail account and run this again.")
except Exception as x:
    sys.exit(f"Could not send: {type(x).__name__}: {x}")
'; then
  echo "Nothing was changed."; exit 1
fi
echo "Test email sent."
umask 077
T=$(mktemp .env.XXXXXX)
grep -v '^SMTP_PASSWORD=' .env > "$T"
printf 'SMTP_PASSWORD=%s\n' "$P" >> "$T"
mv "$T" .env
echo "Saved. Restarting..."
sudo docker compose --env-file .env -f deploy/docker-compose.yml -f deploy/server/docker-compose.server.yml up -d >/dev/null 2>&1 \
  || { echo "The password is saved, but the restart failed. Tell Claude."; exit 1; }
echo "Done. Sign-in codes can now be sent."
