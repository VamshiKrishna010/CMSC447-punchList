"""Start and poll export/report jobs (SRS 4.14, Use Cases 6 and 7). Admin only (Table 4.1)."""

import uuid

from fastapi import APIRouter, BackgroundTasks, Request
from sqlalchemy import func, select

from ..deps import DB, CurrentUser, project_context
from ..errors import ApiError, not_found
from ..models import Drawing, ExportFormat, ExportJob, ExportKind, JobStatus, utcnow
from ..permissions import Perm
from ..schemas import ExportIn, ExportOut
from ..services.exports import export_query, run_export
from ..storage import get_storage

router = APIRouter(tags=["exports"])
LARGE_REPORT = 5000  # UC7 3a


def _out(job: ExportJob) -> ExportOut:
    downloadable = job.status == JobStatus.ready and job.file_path and job.expires_at and job.expires_at > utcnow()
    return ExportOut(
        id=job.id,
        project_id=job.project_id,
        kind=job.kind,
        format=job.format,
        status=job.status,
        item_count=job.item_count,
        created_at=job.created_at,
        completed_at=job.completed_at,
        expires_at=job.expires_at,
        download_url=get_storage().presign_get(job.file_path, job.file_name) if downloadable else None,
        file_name=job.file_name,
        error=job.error if job.status == JobStatus.failed else None,
    )


@router.post("/projects/{project_id}/exports", response_model=ExportOut, status_code=202)
def start_export(
    project_id: uuid.UUID, body: ExportIn, request: Request, background: BackgroundTasks, user: CurrentUser, db: DB
):
    ctx = project_context(db, user, project_id)
    ctx.require(Perm.export_run)
    if body.kind == ExportKind.drawing_pdf:
        drawing = db.get(Drawing, body.drawing_id) if body.drawing_id else None
        if not drawing or drawing.project_id != ctx.project.id:
            raise ApiError(422, "validation", "Choose a drawing in this project to export.")
        if body.format != ExportFormat.pdf:
            raise ApiError(422, "validation", "Drawings export as PDF only.")
    query = export_query(ctx.project.id, body.kind, body.filters, body.drawing_id, body.order)
    count = db.scalar(select(func.count()).select_from(query.order_by(None).subquery()))
    if count == 0:
        raise ApiError(422, "no_items", "No items to export.")
    if count > LARGE_REPORT and body.format == ExportFormat.pdf:
        raise ApiError(
            422, "too_many_items", "More than 5,000 items match. Use CSV or narrow the filters.", item_count=count
        )
    job = ExportJob(
        project_id=ctx.project.id,
        requested_by=user.id,
        kind=body.kind,
        format=body.format,
        item_count=count,
        params={
            "filters": body.filters.model_dump(mode="json", exclude_none=True),
            "drawing_id": str(body.drawing_id) if body.drawing_id else None,
            "include_markups": body.include_markups,
            "include_photos": body.include_photos,
            "order": body.order,
        },
    )
    db.add(job)
    db.commit()
    background.add_task(run_export, request.app.state.session_factory, job.id)
    return _out(job)


@router.get("/projects/{project_id}/exports", response_model=list[ExportOut])
def list_exports(project_id: uuid.UUID, user: CurrentUser, db: DB):
    ctx = project_context(db, user, project_id)
    ctx.require(Perm.export_run)
    jobs = db.scalars(
        select(ExportJob).where(ExportJob.project_id == ctx.project.id).order_by(ExportJob.created_at.desc()).limit(25)
    ).all()
    return [_out(job) for job in jobs]


@router.get("/exports/{export_id}", response_model=ExportOut)
def get_export(export_id: uuid.UUID, user: CurrentUser, db: DB):
    job = db.get(ExportJob, export_id)
    if not job:
        raise not_found("export")
    try:
        ctx = project_context(db, user, job.project_id)
    except ApiError:
        raise not_found("export") from None
    ctx.require(Perm.export_run)
    return _out(job)
