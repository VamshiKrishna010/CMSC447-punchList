"""Background export jobs (SRS 4.14.5, Use Cases 6 and 7)."""

import logging
import re
import uuid
from collections.abc import Callable
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import (
    Action,
    Drawing,
    ExportFormat,
    ExportJob,
    ExportKind,
    JobStatus,
    NotificationType,
    Project,
    ProjectMember,
    User,
    utcnow,
)
from ..schemas import ExportFilters
from ..storage import get_storage
from . import activity, reports
from .notify import deliver_pending_emails, notify
from .queries import apply_sort, filtered_items

logger = logging.getLogger("punchlist.exports")
MAX_ATTEMPTS = 2  # first try plus one retry (UC6 2b)


def export_query(project_id: uuid.UUID, kind: ExportKind, filters: ExportFilters, drawing_id, order):
    data = filters.model_dump()
    if kind == ExportKind.drawing_pdf:
        data["drawing_id"] = drawing_id
    query = filtered_items(project_id, include_voided=kind == ExportKind.summary, **data)
    return apply_sort(query, order if kind == ExportKind.drawing_pdf else ["item_number"])


def _file_name(project: Project, job: ExportJob, drawing: Drawing | None) -> str:
    base = {
        ExportKind.drawing_pdf: drawing.drawing_name if drawing else "drawing",
        ExportKind.summary: "punch-list-summary",
        ExportKind.assignee_overdue: "assignee-overdue",
    }[job.kind]
    slug = re.sub(r"[^A-Za-z0-9]+", "-", f"{project.name}-{base}").strip("-")[:80]
    return f"{slug}-{utcnow():%Y%m%d-%H%M}.{job.format.value}"


def build_export(db: Session, job: ExportJob) -> tuple[bytes, str, int]:
    project = db.get(Project, job.project_id)
    user = db.get(User, job.requested_by)
    params = job.params or {}
    filters = ExportFilters(**params.get("filters", {}))
    drawing = db.get(Drawing, uuid.UUID(params["drawing_id"])) if params.get("drawing_id") else None
    items = list(
        db.scalars(
            export_query(
                project.id, job.kind, filters, drawing.id if drawing else None, params.get("order", ["item_number"])
            )
        ).unique()
    )
    stamp = reports.Stamp(project=project, user=user, at=utcnow())
    if job.kind == ExportKind.drawing_pdf:
        data = reports.drawing_pdf(
            db, drawing, items, stamp, params.get("include_markups", True), params.get("include_photos", True)
        )
    elif job.kind == ExportKind.summary:
        data = (reports.summary_csv if job.format == ExportFormat.csv else reports.summary_pdf)(items, stamp)
    else:
        data = (reports.assignee_csv if job.format == ExportFormat.csv else reports.assignee_pdf)(items, stamp)
    return data, _file_name(project, job, drawing), len(items)


def run_export(session_factory: Callable[[], Session], job_id: uuid.UUID) -> None:
    """Build the file, store it for 24 hours, and notify the requester."""
    settings = get_settings()
    with session_factory() as db:
        job = db.get(ExportJob, job_id)
        if not job or job.status not in (JobStatus.queued, JobStatus.failed):
            return
        project = db.get(Project, job.project_id)
        user = db.get(User, job.requested_by)
        while job.attempts < MAX_ATTEMPTS:
            job.attempts += 1
            job.status = JobStatus.running
            db.commit()
            try:
                data, name, count = build_export(db, job)
                key = f"exports/{job.project_id}/{job.id}.{job.format.value}"
                content_type = "application/pdf" if job.format == ExportFormat.pdf else "text/csv"
                get_storage().write(key, data, content_type)
                job.file_path, job.file_name, job.item_count = key, name, count
                job.status = JobStatus.ready
                job.completed_at = utcnow()
                job.expires_at = job.completed_at + timedelta(hours=settings.export_ttl_hours)
                job.error = None
                member = db.scalar(
                    select(ProjectMember).where(
                        ProjectMember.project_id == project.id, ProjectMember.user_id == user.id
                    )
                )
                activity.log(
                    db,
                    project_id=project.id,
                    action=Action.exported,
                    actor=member,
                    details={"export_id": job.id, "kind": job.kind, "format": job.format, "items": count},
                )
                notify(
                    db,
                    recipients=[user],
                    type=NotificationType.export_ready,
                    message=f"Your {name} export is ready to download",
                    project=project,
                    export_job_id=job.id,
                )
                db.commit()
                break
            except Exception as error:  # noqa: BLE001 - record and retry once
                db.rollback()
                job = db.get(ExportJob, job_id)
                logger.exception("Export %s failed (attempt %s)", job_id, job.attempts)
                job.status = JobStatus.failed
                job.error = str(error)[:500]
                db.commit()
        if job.status == JobStatus.failed:
            notify(
                db,
                recipients=[user],
                type=NotificationType.export_ready,
                message="Your export failed. Try again or contact support.",
                project=project,
                export_job_id=job.id,
            )
            db.commit()
        deliver_pending_emails(db)
