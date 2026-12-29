#!/usr/bin/env bash
# Sets the mailbox that sends sign-in codes. It logs in and sends a test email first, and saves only if that worked.
#   bash deploy/server/set-mail-password.sh                          (same mailbox, new password)
#   bash deploy/server/set-mail-password.sh info@mera-saathi.com     (a Hostinger mailbox)
#   bash deploy/server/set-mail-password.sh me@example.com smtp.example.com
set -euo pipefail
cd "$(dirname "$0")/../.."
get() { grep "^$1=" .env | tail -1 | cut -d= -f2-; }
USER_=${1:-$(get SMTP_USER)}
if [ -n "${2:-}" ]; then HOST_=$2
elif [[ "$USER_" == *@gmail.com ]]; then HOST_=smtp.gmail.com
elif [ "$USER_" = "$(get SMTP_USER)" ]; then HOST_=$(get SMTP_HOST)
else HOST_=smtp.hostinger.com; fi
TO=$(get ADMIN_EMAILS); TO=${TO%%,*}; TO=${TO:-$USER_}

if [ "$HOST_" = smtp.gmail.com ]; then
  read -rsp "Paste the 16-letter Gmail App password of $USER_ (it stays hidden), then press Enter: " P; echo
  P=${P//[^a-zA-Z]/}   # Google shows it with spaces, and copies them as special characters
  if ! [[ "$P" =~ ^[a-zA-Z]{16}$ ]]; then
    echo "That isn't 16 letters, so nothing was changed. Run this again."; exit 1
  fi
else
  read -rsp "Password of the mailbox $USER_ (it stays hidden), then press Enter: " P; echo
  if [ -z "$P" ]; then echo "Nothing was typed, so nothing was changed. Run this again."; exit 1; fi
fi
echo "Checking it with $HOST_ and sending a test email to $TO..."
if ! printf '%s' "$P" | M_HOST=$HOST_ M_USER=$USER_ M_TO=$TO python3 -c '
import os, smtplib, ssl, sys
from email.message import EmailMessage
e = os.environ
m = EmailMessage()
m["From"], m["To"], m["Subject"] = e["M_USER"], e["M_TO"], "Saathi test: sign-in emails work"
m.set_content("The website can now send sign-in codes from " + e["M_USER"] + ".\n")
try:
    with smtplib.SMTP(e["M_HOST"], int(e.get("M_PORT", "587")), timeout=20) as s:
        s.starttls(context=ssl.create_default_context())
        s.login(e["M_USER"], sys.stdin.read())
        s.send_message(m)
except smtplib.SMTPAuthenticationError:
    sys.exit("The mail server refused this password." + (" Make a new App password in the same Gmail account and run this again." if "gmail" in e["M_HOST"] else " Check the password of the mailbox and run this again."))
except Exception as x:
    sys.exit(f"Could not send: {type(x).__name__}: {x}")
'; then
  echo "Nothing was changed."; exit 1
fi
echo "Test email sent."
umask 077
T=$(mktemp .env.XXXXXX)
grep -vE '^SMTP_(HOST|PORT|STARTTLS|USER|FROM|PASSWORD)=' .env > "$T"
printf 'SMTP_HOST=%s\nSMTP_PORT=587\nSMTP_STARTTLS=true\nSMTP_USER=%s\nSMTP_FROM=%s\n' "$HOST_" "$USER_" "$USER_" >> "$T"
printf "SMTP_PASSWORD='%s'\n" "${P//\'/\\\'}" >> "$T"   # in quotes: a $ or # in it stays as typed
mv "$T" .env
echo "Saved. Restarting the sign-in part (up to 2 minutes; the rest of the website stays up)..."
sudo docker compose --env-file .env -f deploy/docker-compose.yml -f deploy/server/docker-compose.server.yml up -d --no-deps --wait auth >/dev/null 2>&1 \
  || { echo "The password is saved, but the restart failed. Tell Claude."; exit 1; }
echo "Done. Sign-in codes can now be sent."
