"""In-app notifications plus email delivery (SRS 4.12, 7.4.5, 8.5.2)."""

import uuid
from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Notification, NotificationType, Project, PunchItem, User, utcnow
from .email import send_email


def item_label(item: PunchItem) -> str:
    return f"#{item.item_number} {item.title}"


def item_link(item: PunchItem) -> str:
    return f"{get_settings().app_base_url}/projects/{item.project_id}/items/{item.id}"


def notify(
    db: Session,
    *,
    recipients: Iterable[User | None],
    type: NotificationType,
    message: str,
    actor: User | None = None,
    project: Project | None = None,
    item: PunchItem | None = None,
    export_job_id: uuid.UUID | None = None,
    change: str | None = None,
) -> list[Notification]:
    """Create one notification per distinct recipient, never for the acting user."""
    created: list[Notification] = []
    seen: set[uuid.UUID] = set()
    for user in recipients:
        if user is None or user.id in seen or (actor and user.id == actor.id) or not user.is_active:
            continue
        seen.add(user.id)
        subject = f"[PunchList] {project.name}: {message}" if project else f"[PunchList] {message}"
        lines = [message, ""]
        if project:
            lines.append(f"Project: {project.name}")
        if item:
            lines.append(f"Item: {item_label(item)}")
        if change:
            lines.append(f"Change: {change}")
        if item:
            lines += ["", f"Open the item (you may be asked to sign in): {item_link(item)}"]
        notification = Notification(
            recipient_id=user.id,
            project_id=project.id if project else None,
            punch_item_id=item.id if item else None,
            export_job_id=export_job_id,
            type=type,
            message=message[:500],
            email_subject=subject[:200],
            email_body="\n".join(lines),
        )
        db.add(notification)
        created.append(notification)
    return created


def email_enabled(user: User, type: NotificationType) -> bool:
    """Email can be switched off per type; in-app notifications are always on (SRS 4.12.3)."""
    return (user.email_preferences or {}).get(type.value, True) is not False


def deliver_pending_emails(db: Session, limit: int = 200) -> int:
    """Send queued notification emails. Safe to run repeatedly (worker/scheduler entry point)."""
    pending = db.scalars(
        select(Notification).where(Notification.email_state == "pending").order_by(Notification.created_at).limit(limit)
    ).all()
    sent = 0
    for notification in pending:
        user = db.get(User, notification.recipient_id)
        if not user or not email_enabled(user, notification.type):
            notification.email_state = "skipped"
            continue
        if send_email(user.email, notification.email_subject or notification.message, notification.email_body or ""):
            notification.email_state = "sent"
            notification.emailed_at = utcnow()
            sent += 1
        else:
            notification.email_state = "failed"
    db.commit()
    return sent
