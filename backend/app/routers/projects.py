"""Projects, membership, and the project activity log (SRS 4.2, 4.3, 4.13.4)."""

import uuid
from datetime import date, datetime, time, timedelta

from fastapi import APIRouter, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..deps import DB, CurrentUser, ProjectContext, active_membership, project_context
from ..errors import ApiError, forbidden, not_found
from ..models import (
    ROLE_IDS,
    Action,
    ActivityHistory,
    Company,
    ItemStatus,
    Project,
    ProjectMember,
    PunchItem,
    RoleKey,
    TokenPurpose,
    User,
    utcnow,
)
from ..permissions import Perm
from ..schemas import (
    HistoryOut,
    MemberAddIn,
    MemberInviteIn,
    MemberOut,
    MemberPatch,
    ProjectDetailOut,
    ProjectIn,
    ProjectPatch,
    ProjectSummaryOut,
)
from ..serializers import can_create_projects, person_out, project_summaries
from ..services import activity
from ..services.email import send_email
from .auth import create_emailed_token

router = APIRouter(tags=["projects"])


def _detail(db: Session, ctx: ProjectContext) -> ProjectDetailOut:
    summary = project_summaries(db, [ctx.member])[0]
    return ProjectDetailOut(
        **summary.model_dump(), companies=ctx.project.companies, created_date=ctx.project.created_date
    )


def _set_companies(db: Session, project: Project, company_ids: list[uuid.UUID]) -> None:
    companies = db.scalars(select(Company).where(Company.id.in_(company_ids))).all() if company_ids else []
    if len(companies) != len(set(company_ids)):
        raise ApiError(422, "validation", "One or more companies do not exist.")
    project.companies = list(companies)


@router.get("/projects", response_model=list[ProjectSummaryOut])
def list_projects(user: CurrentUser, db: DB):
    """Only projects the user belongs to, archived included (SRS 4.3.4, BR-05)."""
    memberships = db.scalars(
        select(ProjectMember)
        .join(Project, Project.id == ProjectMember.project_id)
        .where(ProjectMember.user_id == user.id, ProjectMember.removed_at.is_(None))
        .order_by(Project.is_archived, Project.updated_at.desc())
    ).all()
    return project_summaries(db, list(memberships))


@router.post("/projects", response_model=ProjectDetailOut, status_code=201)
def create_project(body: ProjectIn, user: CurrentUser, db: DB):
    """SRS 4.3.1. The creator becomes the project's first Admin (assumption 2.5.4)."""
    if not can_create_projects(db, user):
        raise forbidden("Only Admins can create projects.")
    if body.start_date and body.end_date and body.end_date < body.start_date:
        raise ApiError(422, "validation", "Expected end date must be on or after the start date.")
    project = Project(
        name=body.name.strip(),
        description=body.description,
        location=body.location,
        start_date=body.start_date,
        end_date=body.end_date,
        status=body.status,
    )
    db.add(project)
    db.flush()
    _set_companies(db, project, body.company_ids)
    member = ProjectMember(user_id=user.id, project_id=project.id, role_id=ROLE_IDS[RoleKey.admin])
    db.add(member)
    db.flush()
    activity.log(db, project_id=project.id, action=Action.project_created, actor=member, details={"name": project.name})
    db.commit()
    return _detail(db, ProjectContext(user=user, project=project, member=member))


@router.get("/projects/{project_id}", response_model=ProjectDetailOut)
def get_project(project_id: uuid.UUID, user: CurrentUser, db: DB):
    return _detail(db, project_context(db, user, project_id))


@router.patch("/projects/{project_id}", response_model=ProjectDetailOut)
def update_project(project_id: uuid.UUID, body: ProjectPatch, user: CurrentUser, db: DB):
    """SRS 4.3.2. Archived projects are read-only except for un-archiving."""
    ctx = project_context(db, user, project_id)
    ctx.require(Perm.project_manage)
    data = body.model_dump(exclude_unset=True)
    archiving = data.pop("is_archived", None)
    if ctx.project.is_archived and data:
        ctx.require_writable()
    project = ctx.project
    start_date = data.get("start_date", project.start_date)
    end_date = data.get("end_date", project.end_date)
    if start_date and end_date and end_date < start_date:
        raise ApiError(422, "validation", "Expected end date must be on or after the start date.")
    before = {
        "name": project.name,
        "description": project.description,
        "location": project.location,
        "start_date": project.start_date,
        "end_date": project.end_date,
        "status": project.status,
    }
    if "company_ids" in data:
        _set_companies(db, project, data.pop("company_ids") or [])
    for field, value in data.items():
        if field == "name" and value is None:
            raise ApiError(422, "validation", "A project needs a name.")
        if field == "status" and value is None:
            raise ApiError(422, "validation", "Choose a project status.")
        setattr(project, field, value)
    changed = activity.changes(before, {key: getattr(project, key) for key in before})
    if changed:
        activity.log(
            db, project_id=project.id, action=Action.project_updated, actor=ctx.member, details={"changes": changed}
        )
    if archiving is not None and archiving != project.is_archived:
        project.is_archived = archiving
        activity.log(
            db,
            project_id=project.id,
            action=Action.project_archived if archiving else Action.project_updated,
            actor=ctx.member,
            details={"changes": {"is_archived": [not archiving, archiving]}},
        )
    project.updated_at = utcnow()
    db.commit()
    return _detail(db, ctx)


# ----- Members ----------------------------------------------------------------------------


def _member_out(db: Session, member: ProjectMember) -> MemberOut:
    user = member.user
    return MemberOut(
        id=member.id,
        user_id=user.id,
        first_name=user.first_name,
        last_name=user.last_name,
        email=user.email,
        company=user.company,
        role=member.role,
        joined_date=member.joined_date,
        is_active=user.is_active,
        invitation_pending=user.password_hash is None,
    )


def _active_members(db: Session, project_id: uuid.UUID) -> list[ProjectMember]:
    return list(
        db.scalars(
            select(ProjectMember)
            .where(ProjectMember.project_id == project_id, ProjectMember.removed_at.is_(None))
            .order_by(ProjectMember.joined_date)
        )
    )


def _member_in_project(db: Session, ctx: ProjectContext, member_id: uuid.UUID) -> ProjectMember:
    member = db.get(ProjectMember, member_id)
    if not member or member.project_id != ctx.project.id or member.removed_at:
        raise not_found("member")
    return member


def _admin_count(db: Session, project_id: uuid.UUID) -> int:
    return db.scalar(
        select(func.count())
        .select_from(ProjectMember)
        .where(
            ProjectMember.project_id == project_id,
            ProjectMember.removed_at.is_(None),
            ProjectMember.role_id == ROLE_IDS[RoleKey.admin],
        )
    )


@router.get("/projects/{project_id}/members", response_model=list[MemberOut])
def list_members(project_id: uuid.UUID, user: CurrentUser, db: DB):
    """Every member can see the roster (assignee pickers and @mentions use it)."""
    ctx = project_context(db, user, project_id)
    return [_member_out(db, member) for member in _active_members(db, ctx.project.id)]


def _add_member(db: Session, ctx: ProjectContext, target: User, role: RoleKey) -> ProjectMember:
    existing = db.scalar(
        select(ProjectMember).where(ProjectMember.project_id == ctx.project.id, ProjectMember.user_id == target.id)
    )
    if existing and not existing.removed_at:
        raise ApiError(409, "already_member", "This person is already on the project.")
    if existing:
        existing.removed_at = None
        existing.role_id = ROLE_IDS[role]
        existing.joined_date = utcnow()
        member = existing
    else:
        member = ProjectMember(user_id=target.id, project_id=ctx.project.id, role_id=ROLE_IDS[role])
        db.add(member)
    db.flush()
    activity.log(
        db,
        project_id=ctx.project.id,
        action=Action.member_added,
        actor=ctx.member,
        details={"user_id": target.id, "name": target.full_name, "role": role},
    )
    return member


@router.post("/projects/{project_id}/members", response_model=MemberOut, status_code=201)
def add_member(project_id: uuid.UUID, body: MemberAddIn, user: CurrentUser, db: DB):
    """Add an existing user (SRS 4.3.3)."""
    ctx = project_context(db, user, project_id)
    ctx.require(Perm.project_manage)
    ctx.require_writable()
    target = db.get(User, body.user_id)
    if not target:
        raise not_found("user")
    if not target.is_active:
        raise ApiError(409, "user_deactivated", "Reactivate this person before adding them.")
    member = _add_member(db, ctx, target, body.role)
    db.commit()
    return _member_out(db, member)


def _send_invitation(db: Session, ctx: ProjectContext, target: User) -> None:
    settings = get_settings()
    token = create_emailed_token(db, target, TokenPurpose.invitation)
    db.commit()
    send_email(
        target.email,
        f"You're invited to {ctx.project.name} on PunchList",
        f"Hi {target.first_name},\n\n{ctx.user.full_name} added you to {ctx.project.name}. Set your password "
        f"within {settings.invitation_token_hours} hours to get started:\n\n"
        f"{settings.app_base_url}/set-password?token={token}\n",
    )


@router.post("/projects/{project_id}/members/invite", response_model=MemberOut, status_code=201)
def invite_member(project_id: uuid.UUID, body: MemberInviteIn, user: CurrentUser, db: DB):
    """Admins create accounts by invitation; the link is valid for 72 hours (SRS 4.1.1)."""
    ctx = project_context(db, user, project_id)
    ctx.require(Perm.project_manage)
    ctx.require_writable()
    email = str(body.email).lower()
    if db.scalar(select(User).where(User.email == email)):
        raise ApiError(409, "user_exists", "An account with this email exists. Add the person instead.")
    if not db.get(Company, body.company_id):
        raise ApiError(422, "validation", "Choose an existing company.")
    target = User(
        first_name=body.first_name.strip(), last_name=body.last_name.strip(), email=email, company_id=body.company_id
    )
    db.add(target)
    db.flush()
    member = _add_member(db, ctx, target, body.role)
    _send_invitation(db, ctx, target)
    return _member_out(db, member)


@router.post("/projects/{project_id}/members/{member_id}/resend-invitation", status_code=204)
def resend_invitation(project_id: uuid.UUID, member_id: uuid.UUID, user: CurrentUser, db: DB):
    ctx = project_context(db, user, project_id)
    ctx.require(Perm.project_manage)
    member = _member_in_project(db, ctx, member_id)
    if member.user.password_hash is not None:
        raise ApiError(409, "invitation_accepted", "This person has already set a password.")
    _send_invitation(db, ctx, member.user)


@router.patch("/projects/{project_id}/members/{member_id}", response_model=MemberOut)
def change_role(project_id: uuid.UUID, member_id: uuid.UUID, body: MemberPatch, user: CurrentUser, db: DB):
    """Takes effect on the member's next request because roles are read per request (SRS 4.2.5)."""
    ctx = project_context(db, user, project_id)
    ctx.require(Perm.project_manage)
    ctx.require_writable()
    member = _member_in_project(db, ctx, member_id)
    if member.role == body.role:
        return _member_out(db, member)
    if member.role == RoleKey.admin and _admin_count(db, ctx.project.id) <= 1:
        raise ApiError(409, "last_admin", "A project needs at least one Admin.")
    activity.log(
        db,
        project_id=ctx.project.id,
        action=Action.role_changed,
        actor=ctx.member,
        details={"user_id": member.user_id, "changes": {"role": [member.role, body.role]}},
    )
    member.role_id = ROLE_IDS[body.role]
    db.commit()
    return _member_out(db, member)


@router.delete("/projects/{project_id}/members/{member_id}", status_code=204)
def remove_member(project_id: uuid.UUID, member_id: uuid.UUID, user: CurrentUser, db: DB):
    """Removal is soft so history stays attributable. Unfinished assignments are cleared (BR-06)."""
    ctx = project_context(db, user, project_id)
    ctx.require(Perm.project_manage)
    ctx.require_writable()
    member = _member_in_project(db, ctx, member_id)
    if member.role == RoleKey.admin and _admin_count(db, ctx.project.id) <= 1:
        raise ApiError(409, "last_admin", "A project needs at least one Admin.")
    items = db.scalars(
        select(PunchItem).where(PunchItem.assigned_to == member.id, PunchItem.status != ItemStatus.closed)
    ).all()
    for item in items:
        activity.log(
            db,
            project_id=ctx.project.id,
            item_id=item.id,
            action=Action.assigned,
            actor=ctx.member,
            details={"changes": {"assignee_id": [str(member.user_id), None]}, "reason": "member removed"},
        )
        item.assigned_to = None
        item.version += 1
        item.updated_at = utcnow()
    member.removed_at = utcnow()
    activity.log(
        db,
        project_id=ctx.project.id,
        action=Action.member_removed,
        actor=ctx.member,
        details={"user_id": member.user_id, "name": member.user.full_name},
    )
    db.commit()


# ----- Project activity log ---------------------------------------------------------------


def history_out(entry: ActivityHistory, item_numbers: dict | None = None) -> HistoryOut:
    return HistoryOut(
        id=entry.id,
        punch_item_id=entry.punch_item_id,
        item_number=(item_numbers or {}).get(entry.punch_item_id),
        action=entry.action.value,
        actor=person_out(entry.actor) if entry.actor else None,
        timestamp=entry.timestamp,
        details=entry.details,
    )


@router.get("/projects/{project_id}/activity", response_model=list[HistoryOut])
def project_activity(
    project_id: uuid.UUID,
    user: CurrentUser,
    db: DB,
    user_id: uuid.UUID | None = None,
    action: Action | None = None,
    date_from: date | None = Query(default=None, alias="from"),
    date_to: date | None = Query(default=None, alias="to"),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
):
    """Admin-only project log, filterable by user, action, and date range (SRS 4.13.4)."""
    ctx = project_context(db, user, project_id)
    ctx.require(Perm.project_manage)
    tz = get_settings().tz
    query = select(ActivityHistory).where(ActivityHistory.project_id == ctx.project.id)
    if user_id:
        member = active_membership(db, user_id, ctx.project.id) or db.scalar(
            select(ProjectMember).where(ProjectMember.project_id == ctx.project.id, ProjectMember.user_id == user_id)
        )
        if member is None:
            return []  # someone who was never in this project has no entries here, not the system's
        query = query.where(ActivityHistory.project_member_id == member.id)
    if action:
        query = query.where(ActivityHistory.action == action)
    if date_from:
        query = query.where(ActivityHistory.timestamp >= datetime.combine(date_from, time.min, tz))
    if date_to:
        query = query.where(ActivityHistory.timestamp < datetime.combine(date_to + timedelta(days=1), time.min, tz))
    entries = db.scalars(query.order_by(ActivityHistory.id.desc()).limit(limit).offset(offset)).all()
    item_ids = {entry.punch_item_id for entry in entries if entry.punch_item_id}
    numbers = dict(db.execute(select(PunchItem.id, PunchItem.item_number).where(PunchItem.id.in_(item_ids))).all())
    return [history_out(entry, numbers) for entry in entries]
