"""Scheduled work: due-date reminders, email delivery, and retention cleanup.

Run once with `python -m app.jobs`, or in-process every few minutes with ENABLE_SCHEDULER=true.
(SRS 7.3.5 names Celery + Redis; these functions are the task bodies a Celery beat would call.)"""

import logging
from datetime import timedelta

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models import (
    ACTIVE_STATUSES,
    ExportJob,
    Notification,
    NotificationType,
    Project,
    PunchItem,
    ReminderLog,
    utcnow,
)
from ..storage import get_storage
from .dates import today
from .notify import deliver_pending_emails, item_label, notify

logger = logging.getLogger("punchlist.jobs")


def send_due_reminders(db: Session) -> int:
    """Due-soon the day before the due date; overdue from the day after. Each only once (8.5.3)."""
    now_day = today()
    sent = 0
    candidates = (
        db.scalars(
            select(PunchItem)
            .join(Project, Project.id == PunchItem.project_id)
            .where(
                PunchItem.is_voided.is_(False),
                PunchItem.status.in_(ACTIVE_STATUSES),
                PunchItem.assigned_to.is_not(None),
                PunchItem.due_date.is_not(None),
                PunchItem.due_date <= now_day + timedelta(days=1),
                Project.is_archived.is_(False),
            )
        )
        .unique()
        .all()
    )
    for item in candidates:
        if item.due_date == now_day + timedelta(days=1):
            kind, type_, text = "due_soon", NotificationType.due_soon, f"{item_label(item)} is due tomorrow"
        elif item.due_date < now_day:
            kind, type_, text = "overdue", NotificationType.overdue, f"{item_label(item)} is overdue"
        else:
            continue
        try:
            with db.begin_nested():
                db.add(ReminderLog(punch_item_id=item.id, kind=kind, due_date=item.due_date))
                db.flush()
        except IntegrityError:
            continue  # already sent for this due date
        project = db.get(Project, item.project_id)
        notify(
            db,
            recipients=[item.assignee.user],
            type=type_,
            message=text,
            project=project,
            item=item,
            change=f"Due date: {item.due_date.isoformat()}",
        )
        sent += 1
    db.commit()
    return sent


def cleanup(db: Session) -> None:
    """Delete notifications after 90 days (6.3.5) and export files after 24 hours (6.3.4)."""
    db.execute(delete(Notification).where(Notification.created_at < utcnow() - timedelta(days=90)))
    storage = get_storage()
    expired = db.scalars(
        select(ExportJob).where(ExportJob.expires_at < utcnow(), ExportJob.file_path.is_not(None))
    ).all()
    for job in expired:
        storage.delete(job.file_path)
        job.file_path = None
    db.commit()


def run_all(db: Session) -> dict:
    reminders = send_due_reminders(db)
    cleanup(db)
    emails = deliver_pending_emails(db)
    logger.info("Jobs ran: %s reminders, %s emails", reminders, emails)
    return {"reminders": reminders, "emails": emails}
