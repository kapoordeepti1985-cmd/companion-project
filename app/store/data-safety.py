"""Google Play's data safety answers. python3 app/store/data-safety.py <Google's empty CSV> <out.csv>, then Import from CSV.
Change this when the website collects something new, together with the privacy policy (web/companion/src/helpers/content.js)."""
import csv
import sys

F, A, D, S, M = "APP_FUNCTIONALITY", "ANALYTICS", "DEVELOPER_COMMUNICATIONS", "FRAUD_PREVENTION_SECURITY", "ACCOUNT_MANAGEMENT"
# type: (must give it?, why). Everything is collected, nothing is shared or sold, nothing is only held in memory.
DATA = {
    "NAME": (True, [F, S, M]),
    "EMAIL": (True, [F, D, S, M]),
    "USER_ACCOUNT": (True, [F, M]),
    "ADDRESS": (False, [F]),
    "PHONE": (True, [F, S, M]),
    "OTHER_PERSONAL": (True, [F, S, M]),            # date of birth, gender, government ID, PAN
    "CREDIT_DEBIT_BANK_ACCOUNT_NUMBER": (True, [F]),  # bank account for payouts
    "OTHER": (False, [F]),                          # earnings from jobs
    "APPROX_LOCATION": (True, [F, A]),              # pincode, areas, city of a visit
    "PRECISE_LOCATION": (False, [F]),               # only on SOS and "near me"
    "OTHER_MESSAGES": (False, [F, S]),
    "PHOTOS": (True, [F, S]),
    "CRASH_LOGS": (True, [F, A]),
    "USER_INTERACTION": (True, [A]),
    "USER_GENERATED_CONTENT": (False, [F]),
    "DEVICE_ID": (True, [F, A, S]),                 # IP address and browser of a visit; the app's ID at Firebase, for alerts
}
ONE = {
    ("PSL_DATA_COLLECTION_COLLECTS_PERSONAL_DATA", ""): "true",
    ("PSL_DATA_COLLECTION_ENCRYPTED_IN_TRANSIT", ""): "true",
    ("PSL_SUPPORTED_ACCOUNT_CREATION_METHODS", "PSL_ACM_USER_ID_OTHER_AUTH"): "true",  # email and a code
    ("PSL_ACCOUNT_DELETION_URL", ""): "https://mera-saathi.com/legal/delete-account",
    ("PSL_SUPPORT_DATA_DELETION_BY_USER", "DATA_DELETION_NO"): "true",  # only with the whole account
}


def answer(q, r):
    if (q, r) in ONE:
        return ONE[q, r]
    if q.startswith("PSL_DATA_TYPES_"):
        return "true" if r.removeprefix("PSL_") in DATA else ""
    if q.startswith("PSL_DATA_USAGE_RESPONSES:"):
        _, kind, what = q.split(":")
        if kind.removeprefix("PSL_") not in DATA:
            return ""
        must, why = DATA[kind.removeprefix("PSL_")]
        if what == "PSL_DATA_USAGE_EPHEMERAL":
            return "false"
        yes = {"PSL_DATA_USAGE_COLLECTION_AND_SHARING": ["PSL_DATA_USAGE_ONLY_COLLECTED"],
               "DATA_USAGE_USER_CONTROL": ["PSL_DATA_USAGE_USER_CONTROL_" + ("REQUIRED" if must else "OPTIONAL")],
               "DATA_USAGE_COLLECTION_PURPOSE": ["PSL_" + w for w in why]}.get(what, [])
        return "true" if r in yes else ""
    return ""


rows = list(csv.reader(open(sys.argv[1], encoding="utf-8-sig")))
seen = {r[1].removeprefix("PSL_") for r in rows if r[0].startswith("PSL_DATA_TYPES_")}
assert set(DATA) <= seen, set(DATA) - seen
with open(sys.argv[2], "w", newline="") as f:
    csv.writer(f).writerows([rows[0]] + [[q, r, answer(q, r), *rest] for q, r, _, *rest in rows[1:]])
