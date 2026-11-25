"""The signed-in user's dashboard in one response (SRS 4.3.4, 4.11.4, 4.13, 7.4.4).

Every summary count is the total of the cross-project item list (GET /punch-items) with the
filter noted in `DashboardSummary`, built by the same `filtered_items` query, so a card's number
always matches the list it links to."""

from datetime import timedelta

from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session

from ..models import ItemStatus, Project, ProjectMember, PunchItem, User, utcnow
from ..schemas import AttentionItemOut, DashboardOut, DashboardSummary
from ..serializers import project_summaries
from .activity import recent_activity
from .dates import is_overdue, today
from .queries import due_soon_clause, filtered_items, overdue_clause
from .trends import visible_trends
from .visibility import active_memberships, scope_clause

UNFINISHED = [ItemStatus.open, ItemStatus.in_progress]
ATTENTION_LIMIT = 10
TREND_DAYS = 14
ACTIVITY_LIMIT = 15


def _count(db: Session, query) -> int:
    return db.scalar(select(func.count()).select_from(query.subquery())) or 0


def week_start():
    """Monday of the current week in the reporting timezone."""
    now = today()
    return now - timedelta(days=now.weekday())


def summary(db: Session, user: User, memberships: list[ProjectMember]) -> DashboardSummary:
    scope = scope_clause(memberships)
    monday = week_start()
    archived = db.scalar(
        select(func.count())
        .select_from(ProjectMember)
        .join(Project, Project.id == ProjectMember.project_id)
        .where(ProjectMember.user_id == user.id, ProjectMember.removed_at.is_(None), Project.is_archived.is_(True))
    )
    return DashboardSummary(
        projects=len(memberships),
        archived_projects=archived or 0,
        open=_count(db, filtered_items(scope=scope, status=UNFINISHED)),
        assigned_to_me=_count(db, filtered_items(scope=scope, assignee_id=user.id, status=UNFINISHED)),
        my_overdue=_count(db, filtered_items(scope=scope, assignee_id=user.id, overdue=True)),
        overdue=_count(db, filtered_items(scope=scope, overdue=True)),
        due_soon=_count(db, filtered_items(scope=scope, due_soon=True)),
        completed_this_week=_count(
            db, filtered_items(scope=scope, status=[ItemStatus.completed], completed_from=monday)
        ),
        week_start=monday,
    )


def attention(db: Session, user: User, memberships: list[ProjectMember]) -> tuple[list[AttentionItemOut], int]:
    """Overdue and due-soon items: mine first, then most overdue first."""
    if not memberships:
        return [], 0
    my_member_ids = [member.id for member in memberships]
    base = (
        select(PunchItem, Project.name)
        .join(Project, Project.id == PunchItem.project_id)
        .where(scope_clause(memberships), PunchItem.is_voided.is_(False), or_(overdue_clause(), due_soon_clause()))
    )
    total = _count(db, base)
    mine_first = case((PunchItem.assigned_to.in_(my_member_ids), 0), else_=1)
    rows = db.execute(
        base.order_by(mine_first, PunchItem.due_date, PunchItem.project_id, PunchItem.item_number).limit(
            ATTENTION_LIMIT
        )
    ).unique()
    now = today()
    out = []
    for item, project_name in rows:
        overdue = is_overdue(item.due_date, item.status, now)
        out.append(
            AttentionItemOut(
                id=item.id,
                assignee_id=item.assignee.user_id if item.assignee else None,
                assignee_name=item.assignee.user.full_name if item.assignee else None,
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
                is_mine=item.assigned_to in my_member_ids,
                is_overdue=overdue,
                days_overdue=(now - item.due_date).days if overdue and item.due_date else 0,
            )
        )
    return out, total


def dashboard(db: Session, user: User) -> DashboardOut:
    memberships = active_memberships(db, user)
    items, total = attention(db, user, memberships)
    activity, _ = recent_activity(db, user, limit=ACTIVITY_LIMIT, memberships=memberships)
    return DashboardOut(
        generated_at=utcnow(),
        today=today(),
        summary=summary(db, user, memberships),
        attention=items,
        attention_total=total,
        recent_projects=project_summaries(db, memberships),
        trends=visible_trends(db, user, TREND_DAYS, memberships),
        activity=activity,
    )
