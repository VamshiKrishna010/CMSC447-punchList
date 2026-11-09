"""Shared punch item filtering and sorting (SRS 4.11.1–4.11.3, 4.14.3)."""

import uuid
from datetime import date, timedelta

from sqlalchemy import Select, String, case, cast, or_, select

from ..errors import ApiError
from ..models import Category, DrawingPin, ItemStatus, Priority, ProjectMember, PunchItem
from .dates import today

PRIORITY_ORDER = case(
    (PunchItem.priority == Priority.critical, 3),
    (PunchItem.priority == Priority.high, 2),
    (PunchItem.priority == Priority.medium, 1),
    else_=0,
)
SORTS = {
    "item_number": PunchItem.item_number,
    "due_date": PunchItem.due_date,
    "priority": PRIORITY_ORDER,
    "created_at": PunchItem.created_at,
    "location": PunchItem.location,
    "status": PunchItem.status,
}


def parse_csv(raw: str | None, enum_cls) -> list | None:
    if not raw:
        return None
    try:
        return [enum_cls(value.strip()) for value in raw.split(",") if value.strip()]
    except ValueError:
        raise ApiError(422, "validation", f"Unknown {enum_cls.__name__.lower()} filter.") from None


def filtered_items(
    project_id: uuid.UUID,
    *,
    status: list[ItemStatus] | None = None,
    category: list[Category] | None = None,
    priority: list[Priority] | None = None,
    assignee_id: uuid.UUID | None = None,
    unassigned: bool = False,
    drawing_id: uuid.UUID | None = None,
    due_from: date | None = None,
    due_to: date | None = None,
    created_from: date | None = None,
    created_to: date | None = None,
    overdue: bool | None = None,
    q: str | None = None,
    include_voided: bool = False,
) -> Select:
    query = select(PunchItem).where(PunchItem.project_id == project_id)
    if not include_voided:
        query = query.where(PunchItem.is_voided.is_(False))
    if status:
        query = query.where(PunchItem.status.in_(status))
    if category:
        query = query.where(PunchItem.category.in_(category))
    if priority:
        query = query.where(PunchItem.priority.in_(priority))
    if assignee_id:
        query = query.where(
            PunchItem.assigned_to.in_(select(ProjectMember.id).where(ProjectMember.user_id == assignee_id))
        )
    if unassigned:
        query = query.where(PunchItem.assigned_to.is_(None))
    if drawing_id:
        query = query.where(PunchItem.pin_id.in_(select(DrawingPin.id).where(DrawingPin.drawing_id == drawing_id)))
    if due_from:
        query = query.where(PunchItem.due_date >= due_from)
    if due_to:
        query = query.where(PunchItem.due_date <= due_to)
    if created_from:
        query = query.where(PunchItem.created_at >= created_from)
    if created_to:
        query = query.where(PunchItem.created_at < created_to + timedelta(days=1))
    if overdue is True:
        query = query.where(PunchItem.due_date < today(), PunchItem.status != ItemStatus.completed)
    elif overdue is False:
        query = query.where(
            or_(PunchItem.due_date.is_(None), PunchItem.due_date >= today(), PunchItem.status == ItemStatus.completed)
        )
    if q and q.strip():
        text = q.strip()
        like = f"%{text.lower()}%"
        terms = [
            PunchItem.title.ilike(like),
            PunchItem.description.ilike(like),
            PunchItem.location.ilike(like),
            cast(PunchItem.item_number, String).like(f"%{text.lstrip('#')}%"),
        ]
        query = query.where(or_(*terms))
    return query


def apply_sort(query: Select, sort: str | list[str]) -> Select:
    """`sort` is a field name or list; prefix with '-' for descending. Ties break on item number."""
    keys = sort if isinstance(sort, list) else [part for part in sort.split(",") if part]
    order = []
    for key in keys:
        descending = key.startswith("-")
        column = SORTS.get(key.lstrip("-"))
        if column is None:
            raise ApiError(422, "validation", f"Unknown sort field '{key}'.")
        if key.lstrip("-") == "due_date":
            order.append(PunchItem.due_date.is_(None))  # no due date sorts last
        order.append(column.desc().nulls_last() if descending else column.asc().nulls_first())
    order.append(PunchItem.item_number.asc())
    return query.order_by(*order)
