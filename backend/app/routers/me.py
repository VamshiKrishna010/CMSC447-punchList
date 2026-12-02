"""The signed-in user's account, assignments, dashboard, and work history (SRS 4.1.6, 4.11.4, 4.12.3)."""

from fastapi import APIRouter, Query
from sqlalchemy import case, select

from ..deps import DB, CurrentUser
from ..errors import ApiError
from ..models import ACTIVE_STATUSES, ItemStatus, NotificationType, Project, ProjectMember, PunchItem
from ..schemas import (
    ActivityListOut,
    AssignedItemOut,
    CurrentUserOut,
    DashboardOut,
    NotificationPreferences,
    PasswordChangeIn,
    ProfileIn,
    WorkTrendsOut,
)
from ..security import hash_password, verify_password
from ..serializers import assigned_out, current_user_out
from ..services.activity import recent_activity
from ..services.dashboard import dashboard
from ..services.dates import today
from ..services.trends import work_trends

router = APIRouter(prefix="/me", tags=["me"])


@router.get("", response_model=CurrentUserOut)
def get_me(user: CurrentUser, db: DB):
    return current_user_out(db, user)


@router.patch("", response_model=CurrentUserOut)
def update_me(body: ProfileIn, user: CurrentUser, db: DB):
    """Users edit their own name (SRS 4.1.6). Email is the login and is not editable here."""
    for field, value in body.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(user, field, value.strip())
    db.commit()
    return current_user_out(db, user)


@router.post("/password", status_code=204)
def change_password(body: PasswordChangeIn, user: CurrentUser, db: DB):
    if not verify_password(body.current_password, user.password_hash):
        raise ApiError(400, "current_password_invalid", "Your current password is incorrect.")
    if verify_password(body.new_password, user.password_hash):
        raise ApiError(422, "password_reused", "Choose a different password from your current password.")
    user.password_hash = hash_password(body.new_password)
    db.commit()


@router.get("/notification-preferences", response_model=NotificationPreferences)
def get_preferences(user: CurrentUser):
    prefs = user.email_preferences or {}
    return NotificationPreferences(email={kind: prefs.get(kind.value, True) is not False for kind in NotificationType})


@router.put("/notification-preferences", response_model=NotificationPreferences)
def set_preferences(body: NotificationPreferences, user: CurrentUser, db: DB):
    user.email_preferences = {**(user.email_preferences or {}), **{k.value: v for k, v in body.email.items()}}
    db.commit()
    return get_preferences(user)


@router.get("/punch-items", response_model=list[AssignedItemOut])
def my_items(
    user: CurrentUser,
    db: DB,
    status: str | None = Query(default=None, description="Comma-separated statuses"),
):
    """Items assigned to me across my projects, overdue first (SRS 4.11.4)."""
    statuses = None
    if status:
        try:
            statuses = [ItemStatus(value.strip()) for value in status.split(",") if value.strip()]
        except ValueError:
            raise ApiError(422, "validation", "Unknown status filter.") from None
    query = (
        select(PunchItem, Project.name)
        .join(ProjectMember, PunchItem.assigned_to == ProjectMember.id)
        .join(Project, Project.id == PunchItem.project_id)
        .where(
            ProjectMember.user_id == user.id,
            ProjectMember.removed_at.is_(None),
            PunchItem.is_voided.is_(False),
        )
    )
    if statuses:
        query = query.where(PunchItem.status.in_(statuses))
    overdue_first = case(((PunchItem.due_date < today()) & PunchItem.status.in_(ACTIVE_STATUSES), 0), else_=1)
    query = query.order_by(overdue_first, PunchItem.due_date.is_(None), PunchItem.due_date, PunchItem.item_number)
    return [assigned_out(item, project_name) for item, project_name in db.execute(query).unique().all()]


@router.get("/work-trends", response_model=WorkTrendsOut)
def my_work_trends(user: CurrentUser, db: DB, days: int = Query(default=14, ge=1, le=90)):
    return WorkTrendsOut(points=work_trends(db, user, days))


@router.get("/dashboard", response_model=DashboardOut)
def my_dashboard(user: CurrentUser, db: DB):
    """Everything the Dashboard shows, scoped to my active projects and role (SRS 4.3.4, 7.4.4)."""
    return dashboard(db, user)


@router.get("/activity", response_model=ActivityListOut)
def my_activity(
    user: CurrentUser,
    db: DB,
    limit: int = Query(default=20, ge=1, le=100),
    before_id: int | None = Query(default=None, ge=1),
):
    """Latest item changes across my projects, newest first; page with `before_id` (SRS 4.13)."""
    entries, next_before_id = recent_activity(db, user, limit=limit, before_id=before_id)
    return ActivityListOut(entries=entries, next_before_id=next_before_id)
