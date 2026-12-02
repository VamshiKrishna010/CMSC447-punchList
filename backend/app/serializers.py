"""Build response bodies from ORM rows."""

import uuid
from collections import defaultdict

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import (
    Comment,
    Drawing,
    ItemStatus,
    Media,
    ProjectMember,
    PunchItem,
    RoleKey,
    User,
)
from .schemas import (
    AssignedItemOut,
    CurrentUserOut,
    ItemDetailOut,
    ItemOut,
    MediaOut,
    PersonOut,
    PinOut,
    ProjectAccess,
    ProjectCounts,
    ProjectSummaryOut,
)
from .services.dates import is_overdue
from .services.queries import overdue_clause
from .services.visibility import scope_clause
from .storage import get_storage


def can_create_projects(db: Session, user: User) -> bool:
    if user.is_system_admin:
        return True
    return (
        db.scalar(
            select(func.count())
            .select_from(ProjectMember)
            .where(
                ProjectMember.user_id == user.id,
                ProjectMember.removed_at.is_(None),
                ProjectMember.role_id == 1,
            )
        )
        > 0
    )


def current_user_out(db: Session, user: User) -> CurrentUserOut:
    return CurrentUserOut(
        id=user.id,
        first_name=user.first_name,
        last_name=user.last_name,
        email=user.email,
        company=user.company,
        can_create_projects=can_create_projects(db, user),
    )


def person_out(member: ProjectMember) -> PersonOut:
    return PersonOut(
        id=member.user_id,
        member_id=member.id,
        name=member.user.full_name,
        company=member.user.company.name,
        role=member.role,
    )


def project_counts(db: Session, memberships: list[ProjectMember]) -> dict[uuid.UUID, ProjectCounts]:
    """Per-project counts of non-voided items the member may see, plus overdue (SRS 4.3.4).

    Admins and Power Collaborators count the whole project; Collaborators count only the
    items assigned to them, the same items the item list shows them."""
    project_ids = [member.project_id for member in memberships]
    result: dict[uuid.UUID, dict[str, int]] = defaultdict(
        lambda: {"open": 0, "in_progress": 0, "ready_for_review": 0, "closed": 0, "overdue": 0, "total": 0}
    )
    if memberships:
        visible = (PunchItem.project_id.in_(project_ids), PunchItem.is_voided.is_(False), scope_clause(memberships))
        rows = db.execute(
            select(PunchItem.project_id, PunchItem.status, func.count())
            .where(*visible)
            .group_by(PunchItem.project_id, PunchItem.status)
        ).all()
        for project_id, status, count in rows:
            result[project_id][ItemStatus(status).value] += count
            result[project_id]["total"] += count
        overdue = db.execute(
            select(PunchItem.project_id, func.count()).where(*visible, overdue_clause()).group_by(PunchItem.project_id)
        ).all()
        for project_id, count in overdue:
            result[project_id]["overdue"] = count
    return {project_id: ProjectCounts(**result[project_id]) for project_id in project_ids}


def project_thumbnails(db: Session, project_ids: list[uuid.UUID]) -> dict[uuid.UUID, str | None]:
    """Thumbnail of each project's first active drawing, as a short-lived signed URL."""
    thumbs: dict[uuid.UUID, str | None] = {project_id: None for project_id in project_ids}
    if not project_ids:
        return thumbs
    rows = db.execute(
        select(Drawing.project_id, Drawing.thumbnail_path)
        .where(
            Drawing.project_id.in_(project_ids),
            Drawing.is_archived.is_(False),
            Drawing.thumbnail_path.is_not(None),
        )
        .order_by(Drawing.upload_date)
    ).all()
    storage = get_storage()
    for project_id, path in rows:
        if thumbs[project_id] is None:
            thumbs[project_id] = storage.presign_get(path)
    return thumbs


def project_access(role: RoleKey) -> ProjectAccess:
    """All members may view drawings (Table 4.1). Reports and exports are Admin-only."""
    return ProjectAccess(can_view_drawings=True, can_read_reports=role == RoleKey.admin)


def project_summaries(db: Session, memberships: list[ProjectMember]) -> list[ProjectSummaryOut]:
    from .models import Project

    ids = [member.project_id for member in memberships]
    projects = {project.id: project for project in db.scalars(select(Project).where(Project.id.in_(ids)))}
    counts = project_counts(db, memberships)
    thumbs = project_thumbnails(db, ids)
    out = []
    for member in memberships:
        project = projects[member.project_id]
        out.append(
            ProjectSummaryOut(
                id=project.id,
                name=project.name,
                description=project.description,
                location=project.location,
                start_date=project.start_date,
                end_date=project.end_date,
                is_archived=project.is_archived,
                status=project.status,
                my_role=member.role,
                access=project_access(member.role),
                counts=counts[project.id],
                thumbnail_url=thumbs[project.id],
                updated_at=project.updated_at,
            )
        )
    return out


# Pin colors the viewer draws: red, yellow, blue (waiting for review), gray (closed).
PIN_COLOR = {
    ItemStatus.open: "#DC2626",
    ItemStatus.in_progress: "#EAB308",
    ItemStatus.ready_for_review: "#2563EB",
    ItemStatus.closed: "#6B7280",
}


def pin_out(item: PunchItem | None, pin) -> PinOut:
    return PinOut(
        id=pin.id,
        drawing_id=pin.drawing_id,
        page_number=pin.page_number,
        x=float(pin.x_position),
        y=float(pin.y_position),
        color=PIN_COLOR[item.status] if item else pin.color,
        punch_item_id=item.id if item else None,
        item_number=item.item_number if item else None,
        status=item.status if item else None,
        is_overdue=is_overdue(item.due_date, item.status) if item else False,
    )


def _counts(db: Session, model, item_ids: list[uuid.UUID], extra=()) -> dict[uuid.UUID, int]:
    if not item_ids:
        return {}
    rows = db.execute(
        select(model.punch_item_id, func.count())
        .where(model.punch_item_id.in_(item_ids), *extra)
        .group_by(model.punch_item_id)
    ).all()
    return dict(rows)


def items_out(db: Session, items: list[PunchItem]) -> list[ItemOut]:
    ids = [item.id for item in items]
    media = _counts(db, Media, ids, (Media.removed_at.is_(None),))
    comments = _counts(db, Comment, ids)
    return [
        ItemOut(
            id=item.id,
            project_id=item.project_id,
            item_number=item.item_number,
            title=item.title,
            description=item.description,
            category=item.category,
            location=item.location,
            status=item.status,
            priority=item.priority,
            due_date=item.due_date,
            is_overdue=is_overdue(item.due_date, item.status) and not item.is_voided,
            assignee_id=item.assignee.user_id if item.assignee else None,
            assignee=person_out(item.assignee) if item.assignee else None,
            created_by=person_out(item.creator),
            created_at=item.created_at,
            updated_at=item.updated_at,
            submitted_at=item.submitted_at,
            completed_at=item.completed_at,
            closed_by=person_out(item.closer) if item.closer else None,
            version=item.version,
            is_voided=item.is_voided,
            void_reason=item.void_reason,
            pin=pin_out(item, item.pin) if item.pin else None,
            drawing={"id": str(item.pin.drawing.id), "name": item.pin.drawing.drawing_name} if item.pin else None,
            media_count=media.get(item.id, 0),
            comment_count=comments.get(item.id, 0),
        )
        for item in items
    ]


def media_out(media: Media) -> MediaOut:
    return MediaOut(
        id=media.id,
        media_type=media.media_type,
        content_type=media.content_type,
        file_size_bytes=media.file_size_bytes,
        original_name=media.original_name,
        url=get_storage().presign_get(media.file_path),
        upload_date=media.upload_date,
        uploaded_by=person_out(media.uploader),
    )


def item_detail_out(db: Session, item: PunchItem) -> ItemDetailOut:
    base = items_out(db, [item])[0]
    media = db.scalars(
        select(Media).where(Media.punch_item_id == item.id, Media.removed_at.is_(None)).order_by(Media.upload_date)
    ).all()
    return ItemDetailOut(**base.model_dump(), media=[media_out(entry) for entry in media])


def assigned_out(item: PunchItem, project_name: str) -> AssignedItemOut:
    return AssignedItemOut(
        id=item.id,
        assignee_id=item.assignee.user_id if item.assignee else None,
        project_id=item.project_id,
        project_name=project_name,
        item_number=item.item_number,
        title=item.title,
        status=item.status,
        priority=item.priority,
        category=item.category,
        location=item.location,
        due_date=item.due_date,
        drawing={"id": str(item.pin.drawing.id), "name": item.pin.drawing.drawing_name} if item.pin else None,
    )
