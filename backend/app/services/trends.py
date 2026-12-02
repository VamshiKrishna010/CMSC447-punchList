"""Daily work history for the dashboard graph, replayed from activity history (SRS 4.13, BR-08)."""

import uuid
from collections import defaultdict
from collections.abc import Callable
from datetime import date, timedelta

from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.orm import Session

from ..models import ROLE_IDS, Action, ActivityHistory, ItemStatus, ProjectMember, PunchItem, RoleKey, User
from .dates import local_date, today
from .visibility import active_memberships, scope_clause

TRACKED = (Action.created, Action.assigned, Action.status_changed, Action.reopened, Action.voided, Action.edited)
# History is append-only (BR-08): entries written before the review workflow say "completed",
# newer ones say "closed". Both mean the work was finished.
DONE = {"completed", ItemStatus.closed.value}

# Replayed per-item state. `exists` turns true at the item's first tracked entry.
State = dict
InScope = Callable[[State, uuid.UUID], bool]


def _replay(entries: list[ActivityHistory], start: date, end: date, in_scope: InScope) -> dict[date, dict]:
    """Replay entries (oldest first) into per-day counts for start..end:
    added     = items that entered scope that day;
    open      = in-scope, unfinished, non-voided items at the end of that day;
    completed = in-scope items that were closed (or, before the review workflow, completed) that day."""
    state: dict[uuid.UUID, State] = defaultdict(
        lambda: {"assignee_id": None, "status": "open", "is_voided": False, "exists": False}
    )
    projects: dict[uuid.UUID, uuid.UUID] = {}
    added: dict[date, int] = defaultdict(int)
    completed: dict[date, int] = defaultdict(int)
    open_by_day: dict[date, int] = {}

    def open_now() -> int:
        return sum(
            1
            for item_id, item in state.items()
            if in_scope(item, projects[item_id]) and item["status"] not in DONE and not item["is_voided"]
        )

    day = start
    for entry in entries:
        entry_day = local_date(entry.timestamp)
        while day < entry_day and day <= end:
            open_by_day[day] = open_now()
            day += timedelta(days=1)
        projects[entry.punch_item_id] = entry.project_id
        item = state[entry.punch_item_id]
        was_in = in_scope(item, entry.project_id)
        was_completed = item["status"] in DONE
        item["exists"] = True
        details = entry.details or {}
        for key, value in (details.get("values") or {}).items():
            if key in item:
                item[key] = value
        for key, pair in (details.get("changes") or {}).items():
            if key in item and isinstance(pair, list) and len(pair) == 2:
                item[key] = pair[1]
        now_in = in_scope(item, entry.project_id)
        if start <= entry_day <= end:
            if not was_in and now_in:
                added[entry_day] += 1
            if now_in and not was_completed and item["status"] in DONE and not item["is_voided"]:
                completed[entry_day] += 1
    while day <= end:
        open_by_day[day] = open_now()
        day += timedelta(days=1)
    return {
        start + timedelta(days=offset): {
            "added": added[start + timedelta(days=offset)],
            "open": open_by_day[start + timedelta(days=offset)],
            "completed": completed[start + timedelta(days=offset)],
        }
        for offset in range((end - start).days + 1)
    }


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
    by_day = _replay(list(entries), start, end, lambda item, _project: item["assignee_id"] == me)

    # Today's point is the live count, so the chart always matches the dashboard.
    by_day[end]["open"] = db.scalar(
        select(func.count())
        .select_from(PunchItem)
        .where(
            PunchItem.assigned_to.in_(
                select(ProjectMember.id).where(ProjectMember.user_id == user.id, ProjectMember.removed_at.is_(None))
            ),
            PunchItem.status != ItemStatus.closed,
            PunchItem.is_voided.is_(False),
        )
    )
    return [{"date": day, "added": point["added"], "pending": point["open"]} for day, point in by_day.items()]


def visible_trends(db: Session, user: User, days: int, memberships: list[ProjectMember] | None = None) -> list[dict]:
    """Items added, still open at day's end, and completed per day over the last `days` local
    dates, across the items the user may see (same visibility rule as the item list)."""
    memberships = active_memberships(db, user) if memberships is None else memberships
    me = str(user.id)
    end = today()
    start = end - timedelta(days=days - 1)
    if not memberships:
        return [{"date": start + timedelta(days=n), "added": 0, "open": 0, "completed": 0} for n in range(days)]
    collaborator_projects = {m.project_id for m in memberships if m.role_id == ROLE_IDS[RoleKey.collaborator]}

    def in_scope(item: State, project_id: uuid.UUID) -> bool:
        if project_id in collaborator_projects:
            return item["assignee_id"] == me
        return item["exists"]

    entries = db.scalars(
        select(ActivityHistory)
        .where(
            ActivityHistory.project_id.in_([m.project_id for m in memberships]),
            ActivityHistory.punch_item_id.is_not(None),
            ActivityHistory.action.in_(TRACKED),
        )
        .order_by(ActivityHistory.timestamp, ActivityHistory.id)
    ).all()
    by_day = _replay(list(entries), start, end, in_scope)
    by_day[end]["open"] = db.scalar(
        select(func.count())
        .select_from(PunchItem)
        .where(scope_clause(memberships), PunchItem.is_voided.is_(False), PunchItem.status != ItemStatus.closed)
    )
    return [{"date": day, **point} for day, point in by_day.items()]
