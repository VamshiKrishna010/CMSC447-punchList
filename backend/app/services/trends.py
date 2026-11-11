"""Daily added/pending history for the dashboard graph, replayed from activity history."""

import uuid
from collections import defaultdict
from datetime import timedelta

from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.orm import Session

from ..models import Action, ActivityHistory, ItemStatus, ProjectMember, PunchItem, User
from .dates import local_date, today

TRACKED = (Action.created, Action.assigned, Action.status_changed, Action.reopened, Action.voided, Action.edited)


def work_trends(db: Session, user: User, days: int) -> list[dict]:
    """For each of the last `days` local dates (oldest first):
    added   = items that became assigned to the user that day;
    pending = the user's assigned, unfinished, non-voided items at the end of that day."""
    me = str(user.id)
    end = today()
    start = end - timedelta(days=days - 1)
    project_ids = select(ProjectMember.project_id).where(
        ProjectMember.user_id == user.id, ProjectMember.removed_at.is_(None)
    )
    my_member_ids = select(ProjectMember.id).where(ProjectMember.user_id == user.id)
    entries = db.scalars(
        select(ActivityHistory)
        .where(
            ActivityHistory.project_id.in_(project_ids),
            ActivityHistory.punch_item_id.is_not(None),
            ActivityHistory.action.in_(TRACKED),
            ActivityHistory.punch_item_id.in_(
                select(ActivityHistory.punch_item_id).where(
                    or_(
                        cast(ActivityHistory.details, String).contains(me),
                        ActivityHistory.punch_item_id.in_(
                            select(PunchItem.id).where(PunchItem.assigned_to.in_(my_member_ids))
                        ),
                    )
                )
            ),
        )
        .order_by(ActivityHistory.timestamp, ActivityHistory.id)
    ).all()

    state: dict[uuid.UUID, dict] = defaultdict(lambda: {"assignee_id": None, "status": "open", "is_voided": False})
    added: dict = defaultdict(int)
    pending_by_day: dict = {}

    def pending_now() -> int:
        return sum(
            1
            for item in state.values()
            if item["assignee_id"] == me and item["status"] != ItemStatus.completed.value and not item["is_voided"]
        )

    day = start
    for entry in entries:
        entry_day = local_date(entry.timestamp)
        while day < entry_day and day <= end:
            pending_by_day[day] = pending_now()
            day += timedelta(days=1)
        item = state[entry.punch_item_id]
        was_mine = item["assignee_id"] == me
        details = entry.details or {}
        for key, value in (details.get("values") or {}).items():
            if key in item:
                item[key] = value
        for key, pair in (details.get("changes") or {}).items():
            if key in item and isinstance(pair, list) and len(pair) == 2:
                item[key] = pair[1]
        if not was_mine and item["assignee_id"] == me and start <= entry_day <= end:
            added[entry_day] += 1
    while day <= end:
        pending_by_day[day] = pending_now()
        day += timedelta(days=1)

    # Today's point is the live count, so the chart always matches the dashboard.
    pending_by_day[end] = db.scalar(
        select(func.count())
        .select_from(PunchItem)
        .where(
            PunchItem.assigned_to.in_(
                select(ProjectMember.id).where(ProjectMember.user_id == user.id, ProjectMember.removed_at.is_(None))
            ),
            PunchItem.status != ItemStatus.completed,
            PunchItem.is_voided.is_(False),
        )
    )
    return [
        {
            "date": start + timedelta(days=offset),
            "added": added[start + timedelta(days=offset)],
            "pending": pending_by_day[start + timedelta(days=offset)],
        }
        for offset in range(days)
    ]
