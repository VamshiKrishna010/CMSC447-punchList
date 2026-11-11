"""Companies and user administration (SRS 4.1.7, 6.2.1)."""

import uuid

from fastapi import APIRouter, Query
from sqlalchemy import or_, select, update

from ..deps import DB, CurrentUser
from ..errors import ApiError, forbidden, not_found
from ..models import ROLE_IDS, Company, ProjectMember, RefreshToken, RoleKey, User, utcnow
from ..schemas import CompanyIn, CompanyOut, UserAdminIn, UserSummary
from ..serializers import can_create_projects

router = APIRouter(tags=["users"])


@router.get("/companies", response_model=list[CompanyOut])
def list_companies(user: CurrentUser, db: DB):
    return db.scalars(select(Company).order_by(Company.name)).all()


@router.post("/companies", response_model=CompanyOut, status_code=201)
def create_company(body: CompanyIn, user: CurrentUser, db: DB):
    if not can_create_projects(db, user):
        raise forbidden("Only Admins can add companies.")
    if db.scalar(select(Company).where(Company.name == body.name.strip())):
        raise ApiError(409, "company_exists", "A company with this name already exists.")
    company = Company(name=body.name.strip(), type=body.type, contact_info=body.contact_info)
    db.add(company)
    db.commit()
    return company


@router.get("/users", response_model=list[UserSummary])
def search_users(user: CurrentUser, db: DB, q: str = Query(default="", max_length=100), limit: int = 20):
    """Directory search so Admins can add existing people to a project."""
    if not can_create_projects(db, user):
        raise forbidden("Only Admins can search the user directory.")
    query = select(User).order_by(User.last_name, User.first_name).limit(min(max(limit, 1), 50))
    if q.strip():
        like = f"%{q.strip().lower()}%"
        query = query.where(or_(User.email.like(like), User.first_name.ilike(like), User.last_name.ilike(like)))
    return db.scalars(query).all()


def _admin_over(db, caller: User, target: User) -> bool:
    """A caller administers a user when the caller is Admin on a project the user belongs to."""
    if caller.is_system_admin:
        return True
    admin_projects = select(ProjectMember.project_id).where(
        ProjectMember.user_id == caller.id,
        ProjectMember.role_id == ROLE_IDS[RoleKey.admin],
        ProjectMember.removed_at.is_(None),
    )
    return (
        db.scalar(
            select(ProjectMember.id).where(
                ProjectMember.user_id == target.id, ProjectMember.project_id.in_(admin_projects)
            )
        )
        is not None
    )


@router.patch("/users/{user_id}", response_model=UserSummary)
def set_user_active(user_id: uuid.UUID, body: UserAdminIn, user: CurrentUser, db: DB):
    """Deactivate or reactivate a user. History stays visible; sessions end now (SRS 4.1.7)."""
    target = db.get(User, user_id)
    if not target or not _admin_over(db, user, target):
        raise not_found("user")
    if target.id == user.id:
        raise ApiError(409, "cannot_deactivate_self", "You can't deactivate your own account.")
    target.is_active = body.is_active
    if not body.is_active:
        db.execute(
            update(RefreshToken)
            .where(RefreshToken.user_id == target.id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=utcnow())
        )
    db.commit()
    return target
