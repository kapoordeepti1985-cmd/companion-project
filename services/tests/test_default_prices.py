"""What a new website charges until the admin changes it: every service ₹99 an hour."""
from booking_service import tasks


def test_every_built_in_service_starts_at_99_an_hour():
    assert len(tasks.DEFAULT_SERVICES) == 22
    for slug, _, _, _, kind, rupees, min_hours, minutes, _, _ in tasks.DEFAULT_SERVICES:
        assert (kind, rupees, minutes) == ("hourly", 99, 0) and min_hours >= 1, slug
