"""Punch item business rules (SRS 4.5, 4.8, 4.9; BR-01..BR-07, BR-12; SCRUM-89, SCRUM-95).

Every change and its activity entry are committed in one transaction (SRS 8.2.1)."""

import uuid
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..deps import ProjectContext, active_membership
from ..errors import ApiError, forbidden
from ..models import (
    STATUS_COLOR,
    Action,
    Comment,
    Drawing,
    DrawingPin,
    ItemStatus,
    NotificationType,
    Project,
    ProjectMember,
    PunchItem,
    utcnow,
)
from ..permissions import Perm
from ..schemas import ItemCreateIn, ItemPatch, StatusChangeIn
from . import activity
from .dates import today
from .notify import item_label, notify

S = ItemStatus
# Work moves forward; the assignee, a Power Collaborator, or an Admin may do these (BR-03, BR-04).
FORWARD = {
    (S.open, S.in_progress),  # Start work
    (S.open, S.ready_for_review),  # Submit for review
    (S.in_progress, S.ready_for_review),  # Submit for review
}
APPROVE = (S.ready_for_review, S.closed)  # Admin only (SCRUM-95)
REJECT = (S.ready_for_review, S.in_progress)  # Admin only, with a reason (SCRUM-89)
REOPEN = (S.closed, S.open)  # Admin only, with a reason (SCRUM-95)
STATUS_LABEL = {
    S.open: "Open",
    S.in_progress: "In progress",
    S.ready_for_review: "Ready for review",
    S.closed: "Closed",
}
DETAIL_FIELDS = ("title", "category", "description", "location", "priority")
ASSIGN_FIELDS = ("assignee_id", "due_date")


def resolve_assignee(db: Session, project_id: uuid.UUID, user_id: uuid.UUID | None) -> ProjectMember | None:
    """The assignee must be a current member of the item's project (BR-06)."""
    if user_id is None:
        return None
    member = active_membership(db, user_id, project_id)
    if not member or not member.user.is_active:
        raise ApiError(422, "assignee_not_member", "Choose an assignee who is a member of this project.")
    return member


def check_due_date(due: date | None) -> None:
    """A due date cannot be earlier than the day it is set (BR-07)."""
    if due is not None and due < today():
        raise ApiError(422, "due_date_past", "Due date cannot be in the past.")


def check_version(item: PunchItem, version: int) -> None:
    """Optimistic locking: reject stale saves instead of overwriting (SRS 8.5.4)."""
    if item.version != version:
        raise ApiError(
            409,
            "version_conflict",
            "Someone else changed this item. Review the latest version and try again.",
            current_version=item.version,
        )


def _touch(item: PunchItem, project: Project) -> None:
    now = utcnow()
    item.version += 1
    item.updated_at = now
    project.updated_at = now


def create_item(db: Session, ctx: ProjectContext, body: ItemCreateIn) -> PunchItem:
    ctx.require(Perm.item_create)
    ctx.require_writable()
    # Every item is created together with its one pin (BR-01).
    drawing = db.get(Drawing, body.pin.drawing_id)
    if not drawing or drawing.project_id != ctx.project.id:
        raise ApiError(422, "validation", "Place the pin on a drawing in this project.")
    if drawing.is_archived:
        raise ApiError(409, "drawing_archived", "This drawing is archived. Pins can't be added.")
    if body.pin.page_number > drawing.page_count:
        raise ApiError(422, "validation", f"Page must be between 1 and {drawing.page_count}.")
    check_due_date(body.due_date)
    assignee = resolve_assignee(db, ctx.project.id, body.assignee_id)

    # Lock the project row so concurrent creates never share a number (BR-12).
    # populate_existing replaces the copy this session loaded before it held the lock.
    project = db.scalar(
        select(Project).where(Project.id == ctx.project.id).with_for_update().execution_options(populate_existing=True)
    )
    number = project.next_item_number
    project.next_item_number = number + 1

    pin = DrawingPin(
        drawing_id=drawing.id,
        page_number=body.pin.page_number,
        x_position=body.pin.x,
        y_position=body.pin.y,
        color=STATUS_COLOR[ItemStatus.open],
    )
    db.add(pin)
    db.flush()
    item = PunchItem(
        project_id=project.id,
        pin_id=pin.id,
        item_number=number,
        title=body.title,
        description=body.description,
        category=body.category,
        location=body.location,
        priority=body.priority,
        due_date=body.due_date,
        assigned_to=assignee.id if assignee else None,
        created_by=ctx.member.id,
        status=ItemStatus.open,
    )
    db.add(item)
    project.updated_at = utcnow()
    db.flush()
    activity.log(
        db,
        project_id=project.id,
        item_id=item.id,
        action=Action.created,
        actor=ctx.member,
        details={
            "values": {
                "item_number": number,
                "title": item.title,
                "category": item.category,
                "priority": item.priority,
                "status": item.status,
                "location": item.location,
                "due_date": item.due_date,
                "assignee_id": assignee.user_id if assignee else None,
                "pin": {"drawing_id": drawing.id, "page_number": pin.page_number, "x": body.pin.x, "y": body.pin.y},
            }
        },
    )
    if assignee:
        notify(
            db,
            recipients=[assignee.user],
            type=NotificationType.assigned,
            message=f"{ctx.user.full_name} assigned you {item_label(item)}",
            actor=ctx.user,
            project=project,
            item=item,
            change="Assigned to you",
        )
    return item


def update_item(db: Session, ctx: ProjectContext, item: PunchItem, body: ItemPatch) -> PunchItem:
    ctx.require_writable()
    if item.is_voided:
        raise ApiError(409, "item_voided", "This item is voided and can't be changed.")
    data = body.model_dump(exclude_unset=True)
    data.pop("version")
    detail = {key: data[key] for key in DETAIL_FIELDS if key in data}
    assign = {key: data[key] for key in ASSIGN_FIELDS if key in data}
    if detail:
        ctx.require(Perm.item_create)  # edit item details (Table 4.1)
    if assign:
        ctx.require(Perm.item_assign)
    if not detail and not assign:
        return item
    check_version(item, body.version)
    if item.status == ItemStatus.closed:
        raise ApiError(409, "item_closed", "This item is closed. An Admin must reopen it before it can be changed.")

    if "title" in detail and (detail["title"] is None or not detail["title"].strip()):
        raise ApiError(422, "validation", "Enter a title.")
    if "category" in detail and detail["category"] is None:
        raise ApiError(422, "validation", "Choose a category.")
    if "priority" in detail and detail["priority"] is None:
        raise ApiError(422, "validation", "Choose a priority.")

    before = {field: getattr(item, field) for field in DETAIL_FIELDS}
    for field, value in detail.items():
        setattr(item, field, value.strip() if field == "title" else value)
    detail_changes = activity.changes(before, {field: getattr(item, field) for field in DETAIL_FIELDS})

    previous = item.assignee
    assign_changes: dict = {}
    new_assignee = previous
    if "assignee_id" in assign:
        new_assignee = resolve_assignee(db, item.project_id, assign["assignee_id"])
        if (previous.id if previous else None) != (new_assignee.id if new_assignee else None):
            assign_changes["assignee_id"] = [
                str(previous.user_id) if previous else None,
                str(new_assignee.user_id) if new_assignee else None,
            ]
            item.assigned_to = new_assignee.id if new_assignee else None
            item.assignee = new_assignee
    if "due_date" in assign and assign["due_date"] != item.due_date:
        check_due_date(assign["due_date"])
        assign_changes["due_date"] = [activity.jsonable(item.due_date), activity.jsonable(assign["due_date"])]
        item.due_date = assign["due_date"]

    if not detail_changes and not assign_changes:
        return item
    if detail_changes:
        activity.log(
            db,
            project_id=item.project_id,
            item_id=item.id,
            action=Action.edited,
            actor=ctx.member,
            details={"changes": detail_changes},
        )
    if assign_changes:
        activity.log(
            db,
            project_id=item.project_id,
            item_id=item.id,
            action=Action.assigned,
            actor=ctx.member,
            details={"changes": assign_changes},
        )
    _touch(item, ctx.project)

    if "assignee_id" in assign_changes:
        if new_assignee:
            notify(
                db,
                recipients=[new_assignee.user],
                type=NotificationType.assigned,
                message=f"{ctx.user.full_name} assigned you {item_label(item)}",
                actor=ctx.user,
                project=ctx.project,
                item=item,
                change="Assigned to you",
            )
        if previous:
            notify(
                db,
                recipients=[previous.user],
                type=NotificationType.reassigned,
                message=f"{ctx.user.full_name} reassigned {item_label(item)}"
                + (f" to {new_assignee.user.full_name}" if new_assignee else ""),
                actor=ctx.user,
                project=ctx.project,
                item=item,
                change="Reassigned",
            )
    elif "due_date" in assign_changes and new_assignee:
        notify(
            db,
            recipients=[new_assignee.user],
            type=NotificationType.status_changed,
            message=f"{ctx.user.full_name} changed the due date of {item_label(item)}",
            actor=ctx.user,
            project=ctx.project,
            item=item,
            change=f"Due date: {assign_changes['due_date'][0] or 'none'} → {assign_changes['due_date'][1] or 'none'}",
        )
    return item


def change_status(db: Session, ctx: ProjectContext, item: PunchItem, body: StatusChangeIn) -> PunchItem:
    """Open -> In progress -> Ready for review -> Closed (SCRUM-89).

    The assignee, a Power Collaborator, or an Admin moves work forward and submits it for review.
    Only an Admin approves (Closed), rejects with a reason (back to In progress), or reopens a
    Closed item with a reason (SCRUM-95). Permission is checked before the transition, so a
    role that may never approve gets 403 rather than a validation error."""
    ctx.require_writable()
    if item.is_voided:
        raise ApiError(409, "item_voided", "This item is voided and can't be changed.")
    old, new = item.status, body.status
    is_assignee = item.assignee is not None and item.assignee.user_id == ctx.user.id
    if new == S.closed or (old == S.ready_for_review and new == S.in_progress):
        if not ctx.can(Perm.item_close):
            raise forbidden("Only an Admin can approve or reject an item.")
    elif old == S.closed:
        if not ctx.can(Perm.item_reopen):
            raise forbidden("Only an Admin can reopen a closed item.")
    elif not (ctx.can(Perm.item_status_any) or is_assignee):
        raise forbidden("Only the assignee, a Power Collaborator, or an Admin can change this item's status.")
    check_version(item, body.version)
    transition = (old, new)
    if transition not in FORWARD and transition not in (APPROVE, REJECT, REOPEN):
        raise ApiError(
            422, "invalid_transition", f"An item can't move from {STATUS_LABEL[old]} to {STATUS_LABEL[new]}."
        )
    reason = (body.reason or "").strip()
    if transition == REJECT and not reason:
        raise ApiError(422, "reason_required", "Enter a reason for rejecting the item.")
    if transition == REOPEN and not reason:
        raise ApiError(422, "reason_required", "Enter a reason for reopening the item.")

    now = utcnow()
    item.status = new
    item.pin.color = STATUS_COLOR[new]
    if new == S.ready_for_review:
        item.submitted_at = now
    elif transition == REJECT:
        item.submitted_at = None
    if transition == APPROVE:
        item.completed_at = now
        item.closed_by = ctx.member.id
        item.closer = ctx.member
    elif transition == REOPEN:
        item.completed_at = None
        item.closed_by = None
        item.closer = None
        item.submitted_at = None

    details: dict = {"changes": {"status": [old, new]}}
    comment_body = None
    if transition == REOPEN:
        details["reason"] = reason
        comment_body = f"Reopened: {reason}"
    elif transition == REJECT:
        details["reason"] = reason
        comment_body = f"Rejected: {reason}"
    elif new == S.ready_for_review and (body.note or "").strip():
        details["note"] = body.note.strip()
        comment_body = f"Completion note: {body.note.strip()}"
    if comment_body:
        db.add(Comment(punch_item_id=item.id, author_id=ctx.member.id, body=comment_body[:1000]))
    activity.log(
        db,
        project_id=item.project_id,
        item_id=item.id,
        action=Action.reopened if transition == REOPEN else Action.status_changed,
        actor=ctx.member,
        details=details,
    )
    _touch(item, ctx.project)
    verb = {
        APPROVE: "approved and closed",
        REJECT: "rejected",
        REOPEN: "reopened",
    }.get(transition, "submitted for review" if new == S.ready_for_review else f"marked {STATUS_LABEL[new]}")
    notify(
        db,
        recipients=[item.creator.user, item.assignee.user if item.assignee else None],
        type=NotificationType.status_changed,
        message=f"{ctx.user.full_name} {verb} {item_label(item)}",
        actor=ctx.user,
        project=ctx.project,
        item=item,
        change=f"Status: {STATUS_LABEL[old]} → {STATUS_LABEL[new]}" + (f" (reason: {reason})" if reason else ""),
    )
    return item


def void_item(db: Session, ctx: ProjectContext, item: PunchItem, reason: str) -> PunchItem:
    """Admins void items with a reason; voided items are kept for reports and history (SRS 4.5.8)."""
    ctx.require(Perm.item_void)
    ctx.require_writable()
    if item.is_voided:
        raise ApiError(409, "item_voided", "This item is already voided.")
    item.is_voided = True
    item.void_reason = reason.strip()
    activity.log(
        db,
        project_id=item.project_id,
        item_id=item.id,
        action=Action.voided,
        actor=ctx.member,
        details={"reason": item.void_reason, "changes": {"is_voided": [False, True]}},
    )
    _touch(item, ctx.project)
    return item
