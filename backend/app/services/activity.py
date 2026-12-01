"""Append-only activity history (SRS 4.13, BR-08). Written in the caller's transaction (8.2.1)."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from enum import Enum

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Action, ActivityHistory, Project, ProjectMember, PunchItem, User
from ..schemas import ActivityEntryOut, ActivityItemRef, ActivityProjectRef
from ..serializers import person_out
from .visibility import active_memberships, scope_clause


def jsonable(value):
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, dict):
        return {key: jsonable(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [jsonable(item) for item in value]
    return value


def log(
    db: Session,
    *,
    project_id: uuid.UUID,
    action: Action,
    actor: ProjectMember | None,
    item_id: uuid.UUID | None = None,
    details: dict | None = None,
) -> ActivityHistory:
    entry = ActivityHistory(
        project_id=project_id,
        punch_item_id=item_id,
        project_member_id=actor.id if actor else None,
        action=action,
        details=jsonable(details) if details else None,
    )
    db.add(entry)
    return entry


def changes(before: dict, after: dict) -> dict:
    """Old and new values for every changed field."""
    return {
        field: [jsonable(before.get(field)), jsonable(value)]
        for field, value in after.items()
        if before.get(field) != value
    }


# ----- Cross-project feed (dashboard) -----------------------------------------------------

# Fields whose old/new values are shown; other edits are listed by field name only.
SHOWN_FIELDS = ("title", "priority", "category", "location")


def _change(entry: ActivityHistory, names: dict[str, str]) -> dict:
    details = entry.details or {}
    changes = details.get("changes") or {}
    action = entry.action
    if action in (Action.status_changed, Action.reopened) and "status" in changes:
        old, new = changes["status"]
        return {"status_from": old, "status_to": new}
    if action == Action.assigned:
        out: dict = {}
        if "assignee_id" in changes:
            old, new = changes["assignee_id"]
            out["assignee_from"] = names.get(old) if old else None
            out["assignee_to"] = names.get(new) if new else None
        if "due_date" in changes:
            out["due_from"], out["due_to"] = changes["due_date"]
        return out
    if action == Action.edited:
        return {
            "fields": sorted(changes),
            **{f"{field}_to": changes[field][1] for field in SHOWN_FIELDS if field in changes},
        }
    if action in (Action.media_added, Action.media_removed):
        return {"media_type": details.get("media_type")}
    if action == Action.created:
        assignee = (details.get("values") or {}).get("assignee_id")
        return {"assignee_to": names.get(assignee)} if assignee else {}
    return {}


def recent_activity(
    db: Session,
    user: User,
    *,
    limit: int = 15,
    before_id: int | None = None,
    memberships: list[ProjectMember] | None = None,
) -> tuple[list[ActivityEntryOut], int | None]:
    """Item-level history across my active projects, newest first, limited to items I may see
    now (Collaborators: items currently assigned to them). Returns (entries, next_before_id)."""
    memberships = active_memberships(db, user) if memberships is None else memberships
    if not memberships:
        return [], None
    query = (
        select(ActivityHistory, PunchItem, Project.name)
        .join(PunchItem, PunchItem.id == ActivityHistory.punch_item_id)
        .join(Project, Project.id == ActivityHistory.project_id)
        .where(ActivityHistory.project_id.in_([m.project_id for m in memberships]), scope_clause(memberships))
    )
    if before_id is not None:
        query = query.where(ActivityHistory.id < before_id)
    rows = db.execute(query.order_by(ActivityHistory.id.desc()).limit(limit + 1)).unique().all()
    more = len(rows) > limit
    rows = rows[:limit]

    user_ids: set[str] = set()
    for entry, _, _ in rows:
        details = entry.details or {}
        for value in (details.get("changes") or {}).get("assignee_id") or []:
            if value:
                user_ids.add(value)
        created_for = (details.get("values") or {}).get("assignee_id")
        if created_for:
            user_ids.add(created_for)
    names = {}
    if user_ids:
        parsed = []
        for value in user_ids:
            try:
                parsed.append(uuid.UUID(value))
            except ValueError:
                continue
        names = {str(u.id): u.full_name for u in db.scalars(select(User).where(User.id.in_(parsed)))}

    entries = [
        ActivityEntryOut(
            id=entry.id,
            action=entry.action.value,
            actor=person_out(entry.actor) if entry.actor else None,
            item=ActivityItemRef(id=item.id, number=item.item_number, title=item.title),
            project=ActivityProjectRef(id=entry.project_id, name=project_name),
            timestamp=entry.timestamp,
            change=_change(entry, names),
        )
        for entry, item, project_name in rows
    ]
    return entries, (rows[-1][0].id if more and rows else None)
