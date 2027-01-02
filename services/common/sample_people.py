"""Sample people for trying the dating app, so Discover isn't empty on a test computer.

A few are made around each place where someone opens Discover. Their names end in "(sample)", their pictures are
drawings that say SAMPLE, they are not selfie checked, and they like back, so a match and a chat can be tried.
Only while settings.sample_people is on: never with APP_ENV=production or a DATING_HOST, and the feed leaves them
out there too (match service), even if a test database were copied.
"""
from __future__ import annotations

import datetime as dt
import io
import random
import uuid

from PIL import Image, ImageDraw, ImageFont

from . import geo

DOMAIN = "sample.dating.test"
_IDS = uuid.UUID("6f1d0c52-6f0e-4b43-9a52-3d1f4f6f7c11")
PEOPLE = [   # name, gender, job, activities, goal, about
    ("Ananya", "woman", "Designer", ("coffee_conversation", "walks"), "long_term", "Filter coffee, long walks and bad puns."),
    ("Rohan", "man", "Engineer", ("street_food", "movies"), "long_term", "I know where the best momos are."),
    ("Meera", "woman", "Teacher", ("movies", "temple_visit"), "friends", "Old films and quiet mornings."),
    ("Kabir", "man", "Photographer", ("city_exploring", "coffee_conversation"), "figuring_out", "Always walking around with a camera."),
    ("Zoya", "woman", "Doctor", ("coffee_conversation", "concerts"), "long_term", "Busy weeks, slow Sundays."),
    ("Arjun", "man", "Chef", ("street_food", "dinner_cafe"), "short_term", "I cook, you choose the music."),
    ("Nisha", "woman", "Writer", ("walks", "study_work_buddy"), "figuring_out", "Usually found in a bookshop."),
    ("Vikram", "man", "Architect", ("gym_partner", "city_exploring"), "long_term", "Old buildings and early runs."),
    ("Ira", "non-binary", "Musician", ("concerts", "dancing"), "friends", "Ask me about my next gig."),
    ("Priya", "woman", "Lawyer", ("gym_partner", "dinner_cafe"), "long_term", "Strong opinions on biryani."),
]


def is_sample(user: dict | None) -> bool:
    return str((user or {}).get("email") or "").endswith("@" + DOMAIN)


def _picture(name: str, rnd: random.Random) -> bytes:
    """A simple drawing, never a photo of someone."""
    hue = rnd.randrange(360)
    im = Image.new("RGB", (600, 800), f"hsl({hue}, 60%, 72%)")
    d = ImageDraw.Draw(im)
    skin, hair = rnd.choice(["#f1c9a5", "#d9a066", "#a9714b", "#8a5a3b"]), rnd.choice(["#2b1b17", "#1a1a1a", "#4a2c1d"])
    d.ellipse((165, 170, 435, 520), fill=hair)
    d.ellipse((90, 560, 510, 1100), fill=f"hsl({(hue + 150) % 360}, 45%, 42%)")
    d.rectangle((260, 470, 340, 600), fill=skin)
    d.ellipse((195, 220, 405, 510), fill=skin)
    d.ellipse((245, 340, 265, 364), fill="#222")
    d.ellipse((335, 340, 355, 364), fill="#222")
    d.arc((255, 380, 345, 450), 20, 160, fill="#7a2e2e", width=7)
    d.text((300, 60), "SAMPLE", fill="white", font=ImageFont.load_default(64), anchor="mm", stroke_width=3, stroke_fill="#333")
    out = io.BytesIO()
    im.save(out, "JPEG", quality=85)
    return out.getvalue()


def ensure(s, lat: float, lon: float, age: int, known: set[str], city_id: int | None, save) -> int:
    """Make this area's sample people if they aren't there yet. save(user_id, name, data) stores a picture and returns its key."""
    area, near = geo.encode(lat, lon, 4), max(18, age)
    now, year, added = dt.datetime.now(dt.timezone.utc), dt.date.today().year, 0
    with s.pool.connection() as c:   # a neighbouring area's people are near enough: no second set of the same names
        if c.execute("""SELECT count(*) AS n FROM profiles p JOIN users u ON u.user_id = p.user_id WHERE p.app = 'dating' AND u.email LIKE %s
                          AND p.lat BETWEEN %s AND %s AND p.lon BETWEEN %s AND %s AND p.birth_year BETWEEN %s AND %s
                        HAVING count(*) >= 10""",
                     ("%@" + DOMAIN, lat - .15, lat + .15, lon - .15, lon + .15, year - near - 12, year - near + 12)).fetchone():
            return 0
    for n, (name, gender, job, acts, goal, about) in enumerate(PEOPLE):
        uid = uuid.uuid5(_IDS, f"{area}/{near // 10}/{n}")
        email = f"{uid.hex[:12]}@{DOMAIN}"
        if s.get("profiles", {"user_id": uid}):
            continue
        rnd = random.Random(uid.int)
        born = year - max(18, near + rnd.randint(-5, 5))
        la, lo = geo.blur(lat + rnd.uniform(-.06, .06)), geo.blur(lon + rnd.uniform(-.06, .06))   # within about 9 km
        label = f"{name} (sample)"
        s.insert("users", {"user_id": uid, "app": "dating", "role": "member", "email": email, "email_verified_at": now,
                           "date_of_birth": dt.date(born, 1, 1), "gender": gender, "is_fake": True, "status": "active",
                           "created_at": now, "last_active_at": now})
        s.insert("users_by_email", {"app": "dating", "email": email, "user_id": uid}, if_not_exists=True)
        s.insert("photos_by_user", {"user_id": uid, "position": 0, "photo_id": uuid.uuid5(uid, "photo"),
                                    "storage_key": save(uid, _picture(name, rnd)), "status": "approved", "created_at": now})
        s.insert("profiles", {"user_id": uid, "app": "dating", "display_name": label, "bio": f"Sample profile for testing. {about}",
                              "gender": gender, "birth_year": born, "city_id": city_id, "lat": la, "lon": lo,
                              "geohash5": geo.encode(la, lo, 5), "job_title": job, "languages": {"English", "Hindi"},
                              "activity_slugs": set(acts) & known, "relationship_goal": goal, "is_verified": False, "updated_at": now})
        added += 1
    return added
