"""Append-only activity history (SRS 4.13, BR-08). Written in the caller's transaction (8.2.1)."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from enum import Enum

from sqlalchemy.orm import Session

from ..models import Action, ActivityHistory, ProjectMember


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
