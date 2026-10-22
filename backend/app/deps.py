"""Request dependencies: authentication and per-project authorization."""

import uuid
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .errors import ApiError, forbidden, not_found
from .models import Drawing, Project, ProjectMember, PunchItem, RoleKey, User
from .permissions import Perm, allows
from .security import decode_access_token

DB = Annotated[Session, Depends(get_db)]


def get_current_user(request: Request, db: DB) -> User:
    """Resolve the Bearer token (SRS 7.4.3). Deactivated users are rejected on every request."""
    header = request.headers.get("Authorization", "")
    scheme, _, token = header.partition(" ")
    user_id = decode_access_token(token) if scheme.lower() == "bearer" and token else None
    user = db.get(User, user_id) if user_id else None
    if not user or not user.is_active or not user.password_hash:
        raise ApiError(401, "unauthorized", "Sign in to continue.")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


@dataclass
class ProjectContext:
    user: User
    project: Project
    member: ProjectMember

    @property
    def role(self) -> RoleKey:
        return self.member.role

    def can(self, perm: Perm) -> bool:
        return allows(self.role, perm)

    def require(self, perm: Perm) -> None:
        if not self.can(perm):
            raise forbidden()

    def require_writable(self) -> None:
        """Archived projects are read-only for all roles (SRS 4.3.2)."""
        if self.project.is_archived:
            raise ApiError(409, "project_archived", "This project is archived and read-only.")


def active_membership(db: Session, user_id: uuid.UUID, project_id: uuid.UUID) -> ProjectMember | None:
    return db.scalar(
        select(ProjectMember).where(
            ProjectMember.user_id == user_id,
            ProjectMember.project_id == project_id,
            ProjectMember.removed_at.is_(None),
        )
    )


def project_context(db: Session, user: User, project_id: uuid.UUID) -> ProjectContext:
    """Non-members get 404 so project IDs cannot be probed (SRS 8.1.4, BR-05)."""
    project = db.get(Project, project_id)
    member = active_membership(db, user.id, project_id) if project else None
    if not project or not member:
        raise not_found("project")
    return ProjectContext(user=user, project=project, member=member)


def item_context(db: Session, user: User, item_id: uuid.UUID) -> tuple[ProjectContext, PunchItem]:
    item = db.get(PunchItem, item_id)
    if not item:
        raise not_found("punch item")
    try:
        ctx = project_context(db, user, item.project_id)
    except ApiError:
        raise not_found("punch item") from None
    if ctx.role == RoleKey.collaborator and item.assigned_to != ctx.member.id:
        raise not_found("punch item")
    return ctx, item


def drawing_context(db: Session, user: User, drawing_id: uuid.UUID) -> tuple[ProjectContext, Drawing]:
    drawing = db.get(Drawing, drawing_id)
    if not drawing:
        raise not_found("drawing")
    try:
        ctx = project_context(db, user, drawing.project_id)
    except ApiError:
        raise not_found("drawing") from None
    return ctx, drawing
