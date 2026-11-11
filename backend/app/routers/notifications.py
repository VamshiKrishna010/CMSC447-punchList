"""In-app notifications: list, unread count, mark read (SRS 4.12.2)."""

import uuid

from fastapi import APIRouter, Query
from sqlalchemy import func, select, update

from ..deps import DB, CurrentUser
from ..errors import not_found
from ..models import Notification, utcnow
from ..schemas import NotificationListOut, NotificationOut, NotificationPatch

router = APIRouter(prefix="/notifications", tags=["notifications"])


@router.get("", response_model=NotificationListOut)
def list_notifications(user: CurrentUser, db: DB, limit: int = Query(default=20, ge=1, le=100)):
    rows = db.scalars(
        select(Notification)
        .where(Notification.recipient_id == user.id)
        .order_by(Notification.created_at.desc(), Notification.id)
        .limit(limit)
    ).all()
    unread = db.scalar(
        select(func.count())
        .select_from(Notification)
        .where(Notification.recipient_id == user.id, Notification.is_read.is_(False))
    )
    return NotificationListOut(
        items=[
            NotificationOut(
                id=row.id,
                type=row.type,
                is_read=row.is_read,
                created_at=row.created_at,
                message=row.message,
                project_id=row.project_id,
                punch_item_id=row.punch_item_id,
            )
            for row in rows
        ],
        unread_count=unread,
    )


@router.patch("/{notification_id}", status_code=204)
def mark_read(notification_id: uuid.UUID, body: NotificationPatch, user: CurrentUser, db: DB):
    notification = db.get(Notification, notification_id)
    if not notification or notification.recipient_id != user.id:
        raise not_found("notification")
    if not notification.is_read:
        notification.is_read = True
        notification.read_at = utcnow()
        db.commit()


@router.post("/read-all", status_code=204)
def mark_all_read(user: CurrentUser, db: DB):
    db.execute(
        update(Notification)
        .where(Notification.recipient_id == user.id, Notification.is_read.is_(False))
        .values(is_read=True, read_at=utcnow())
    )
    db.commit()
