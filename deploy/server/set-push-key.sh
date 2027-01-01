#!/usr/bin/env bash
# Puts the Firebase key into .env and restarts the two services that use it, one copy next to the other.
# ~/fb.key = one-time private key made here, ~/fb.b64 = the Firebase key encrypted for it.
set -euo pipefail
cd ~/companion-project
exec 9>.git/saathi-update/lock; flock -n 9 || { echo "An update is running: try later"; exit 1; }
umask 077
python3 - <<'PY'
import base64, hashlib, json, os, re, subprocess, tempfile
h = os.path.expanduser("~")
raw = base64.b64decode(open(h + "/fb.b64").read(), validate=False)
run = lambda *a, **k: subprocess.run(a, check=True, capture_output=True, **k).stdout
with tempfile.TemporaryDirectory() as t:
    open(t + "/p", "wb").write(bytes.fromhex("302a300506032b656e032100") + raw[:32])
    ss = run("openssl", "pkeyutl", "-derive", "-inkey", h + "/fb.key", "-peerform", "DER", "-peerkey", t + "/p")
    plain = run("openssl", "enc", "-d", "-aes-256-cbc", "-K", hashlib.sha256(ss).hexdigest(), "-iv", "0" * 32, input=raw[32:])
a = json.loads(plain)
assert a["project_id"] and a["client_email"] and "PRIVATE KEY" in a["private_key"]
run("openssl", "pkey", "-noout", input=a["private_key"].encode())
old = open(".env").read()
new = re.sub(r"(?m)^FCM_SERVICE_ACCOUNT=.*\n?", "", old).rstrip("\n") + "\nFCM_SERVICE_ACCOUNT=" + base64.b64encode(plain).decode() + "\n"
open(".env.new", "w").write(new); os.chmod(".env.new", os.stat(".env").st_mode & 0o777); os.replace(".env.new", ".env")
print("Saved for", a["project_id"])
PY
eval "$(sed -n '/^d() /p;/^dc() /p;/^running() /p;/^replace() {/,/^}/p;/^updating() {/,/^}/p' deploy/server/auto-update.sh)"
updating on; trap 'updating off' EXIT
replace auth services; replace chat services
rm -f ~/fb.key ~/fb.b64
dc exec -T auth python -c "from common import push; push._google_token(push.fcm_account()); print('Google accepts the key')"
dc exec -T chat python -c "from common import push; print('chat has the key:', bool(push.fcm_account()))"
