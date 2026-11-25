"""Which punch items a user may see across all of their projects.

The same rule as the per-project item list and item detail (`routers/items.list_items`,
`deps.item_context`): Admins and Power Collaborators see every item in the project;
Collaborators see only items currently assigned to them. Removed memberships see nothing.
Archived projects are read-only and left out of cross-project views (dashboard, /punch-items).
"""

from sqlalchemy import ColumnElement, false, or_, select
from sqlalchemy.orm import Session

from ..models import ROLE_IDS, Project, ProjectMember, PunchItem, RoleKey, User

COLLABORATOR = ROLE_IDS[RoleKey.collaborator]


def active_memberships(db: Session, user: User, include_archived: bool = False) -> list[ProjectMember]:
    query = (
        select(ProjectMember)
        .join(Project, Project.id == ProjectMember.project_id)
        .where(ProjectMember.user_id == user.id, ProjectMember.removed_at.is_(None))
    )
    if not include_archived:
        query = query.where(Project.is_archived.is_(False))
    return list(db.scalars(query))


def scope_clause(memberships: list[ProjectMember]) -> ColumnElement[bool]:
    """SQL condition selecting the items visible through these memberships."""
    full = [member.project_id for member in memberships if member.role_id != COLLABORATOR]
    own = [member.id for member in memberships if member.role_id == COLLABORATOR]
    terms = []
    if full:
        terms.append(PunchItem.project_id.in_(full))
    if own:
        terms.append(PunchItem.assigned_to.in_(own))
    return or_(*terms) if terms else false()


def visible_items_clause(db: Session, user: User) -> ColumnElement[bool]:
    return scope_clause(active_memberships(db, user))
