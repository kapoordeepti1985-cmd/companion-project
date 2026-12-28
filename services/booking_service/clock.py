"""Today's date where the customers are (APP_TZ), not where the server is."""
import datetime as dt
from zoneinfo import ZoneInfo

from common.config import settings

TZ = ZoneInfo(settings.app_tz)


def today() -> dt.date:
    return dt.datetime.now(TZ).date()
