import json, sys, os
sys.path.insert(0, "services")
os.environ.update(JWT_SECRET="x" * 40, PUBLIC_URL_COMPANION="https://mera-saathi.com")
from common import push
if sys.argv[1] == "key": print(push.public_key())
else:
    s = json.loads(sys.argv[2]); push._send_web(push.web_token(s["endpoint"], s["keys"]["p256dh"], s["keys"]["auth"]), json.loads(sys.argv[3]), 60); print("sent to", s["endpoint"][:40])
