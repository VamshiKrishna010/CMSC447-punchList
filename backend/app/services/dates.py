"""Date rules evaluated in the reporting timezone (BR-07, SRS 4.8.4)."""

from datetime import date, datetime

from ..config import get_settings
from ..models import ACTIVE_STATUSES, ItemStatus


def today() -> date:
    return datetime.now(get_settings().tz).date()


def local_date(moment: datetime) -> date:
    return moment.astimezone(get_settings().tz).date()


def is_overdue(due_date: date | None, status: ItemStatus, on: date | None = None) -> bool:
    """Overdue when the due date has passed and the work is unfinished (Open or In progress).
    Items waiting for review or closed are never overdue."""
    return due_date is not None and status in ACTIVE_STATUSES and due_date < (on or today())
