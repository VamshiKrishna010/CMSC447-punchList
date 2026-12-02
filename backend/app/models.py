"""ORM models. Mirrors SRS v1.0 Section 6.2 (data dictionary) plus auth and job tables."""

import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from enum import StrEnum

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    TypeDecorator,
    UniqueConstraint,
    Uuid,
    event,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def utcnow() -> datetime:
    return datetime.now(UTC)


class UTCDateTime(TypeDecorator):
    """TIMESTAMPTZ that always returns timezone-aware UTC values (also on SQLite)."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is not None and value.tzinfo is None:
            value = value.replace(tzinfo=UTC)
        return value.astimezone(UTC) if value is not None else None

    def process_result_value(self, value, dialect):
        if value is not None and value.tzinfo is None:
            value = value.replace(tzinfo=UTC)
        return value.astimezone(UTC) if value is not None else None


JSONType = JSON().with_variant(JSONB(), "postgresql")
BigId = BigInteger().with_variant(Integer, "sqlite")


def _enum(enum_cls: type[StrEnum], name: str):
    from sqlalchemy import Enum

    return Enum(
        enum_cls,
        name=name,
        native_enum=False,
        create_constraint=True,
        length=40,
        values_callable=lambda cls: [member.value for member in cls],
        validate_strings=True,
    )


class CompanyType(StrEnum):
    owner = "owner"
    general_contractor = "general_contractor"
    subcontractor = "subcontractor"
    architect_engineer = "architect_engineer"
    facilities = "facilities"


class RoleKey(StrEnum):
    admin = "admin"
    power_collaborator = "power_collaborator"
    collaborator = "collaborator"


ROLE_IDS = {RoleKey.admin: 1, RoleKey.power_collaborator: 2, RoleKey.collaborator: 3}
ROLE_KEYS = {value: key for key, value in ROLE_IDS.items()}


class ItemStatus(StrEnum):
    """Open -> In progress -> Ready for review -> Closed (SCRUM-89). Completed was replaced by
    Ready for review (the assignee says the work is done) and Closed (an Admin verified it)."""

    open = "open"
    in_progress = "in_progress"
    ready_for_review = "ready_for_review"
    closed = "closed"


# Unfinished work: these statuses can be overdue, due soon, and count as "open" (BR-07).
ACTIVE_STATUSES = (ItemStatus.open, ItemStatus.in_progress)


class Priority(StrEnum):
    low = "low"
    medium = "medium"
    high = "high"
    critical = "critical"


PRIORITY_RANK = {Priority.low: 0, Priority.medium: 1, Priority.high: 2, Priority.critical: 3}


class Category(StrEnum):
    architectural = "architectural"
    structural = "structural"
    mechanical_hvac = "mechanical_hvac"
    electrical = "electrical"
    plumbing = "plumbing"
    fire_protection = "fire_protection"
    finishes = "finishes"
    furniture_equipment = "furniture_equipment"
    site = "site"
    other = "other"


class MediaType(StrEnum):
    image = "image"
    video = "video"


class MarkupType(StrEnum):
    freehand = "freehand"
    line = "line"
    arrow = "arrow"
    rectangle = "rectangle"
    ellipse = "ellipse"
    cloud = "cloud"
    text = "text"


class Action(StrEnum):
    """Activity history actions. Item-level values come from SRS 6.2.11."""

    created = "Created"
    edited = "Edited"
    assigned = "Assigned"
    status_changed = "StatusChanged"
    reopened = "Reopened"
    commented = "Commented"
    comment_edited = "CommentEdited"
    media_added = "MediaAdded"
    media_removed = "MediaRemoved"
    markup_added = "MarkupAdded"
    markup_changed = "MarkupChanged"
    markup_removed = "MarkupRemoved"
    pin_moved = "PinMoved"
    voided = "Voided"
    # Project-level entries (SRS 4.13.4, UC1, UC6).
    project_created = "ProjectCreated"
    project_updated = "ProjectUpdated"
    project_archived = "ProjectArchived"
    member_added = "MemberAdded"
    member_removed = "MemberRemoved"
    role_changed = "RoleChanged"
    drawing_uploaded = "DrawingUploaded"
    drawing_updated = "DrawingUpdated"
    drawing_archived = "DrawingArchived"
    exported = "Exported"


class NotificationType(StrEnum):
    assigned = "assigned"
    reassigned = "reassigned"
    status_changed = "status_changed"
    commented = "commented"
    mentioned = "mentioned"
    due_soon = "due_soon"
    overdue = "overdue"
    export_ready = "export_ready"


class TokenPurpose(StrEnum):
    password_reset = "password_reset"
    invitation = "invitation"


class ExportKind(StrEnum):
    drawing_pdf = "drawing_pdf"  # Report 1 (SRS 9.1)
    summary = "summary"  # Report 2 (SRS 9.2)
    assignee_overdue = "assignee_overdue"  # Report 3 (SRS 9.3)


class ExportFormat(StrEnum):
    pdf = "pdf"
    csv = "csv"


class JobStatus(StrEnum):
    queued = "queued"
    running = "running"
    ready = "ready"
    failed = "failed"


STATUS_COLOR = {
    ItemStatus.open: "#D62828",
    ItemStatus.in_progress: "#F76707",
    ItemStatus.ready_for_review: "#2563EB",  # blue (SCRUM-89)
    ItemStatus.closed: "#6B7280",  # gray (SCRUM-89)
}


def new_id() -> uuid.UUID:
    return uuid.uuid4()


class Company(Base):
    __tablename__ = "company"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    type: Mapped[CompanyType] = mapped_column(_enum(CompanyType, "company_type"))
    contact_info: Mapped[str | None] = mapped_column(String(255))


class User(Base):
    __tablename__ = "app_user"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_id)
    first_name: Mapped[str] = mapped_column(String(50))
    last_name: Mapped[str] = mapped_column(String(50))
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)  # stored lowercase
    password_hash: Mapped[str | None] = mapped_column(String(255))  # NULL until invitation accepted
    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("company.id"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    # Workspace-level flag so a fresh install can create its first project.
    is_system_admin: Mapped[bool] = mapped_column(Boolean, default=False)
    failed_login_count: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(UTCDateTime)
    email_preferences: Mapped[dict] = mapped_column(JSONType, default=dict)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)

    company: Mapped[Company] = relationship(lazy="joined")

    @property
    def full_name(self) -> str:
        return f"{self.first_name} {self.last_name}"


class Role(Base):
    __tablename__ = "role"

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, autoincrement=False)
    key: Mapped[str] = mapped_column(String(30), unique=True)
    name: Mapped[str] = mapped_column(String(30), unique=True)
    description: Mapped[str | None] = mapped_column(String(255))


class Project(Base):
    start_date: Mapped[date | None] = mapped_column(Date)
    end_date: Mapped[date | None] = mapped_column(Date)
    __tablename__ = "project"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(Text)
    location: Mapped[str | None] = mapped_column(String(255))
    created_date: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[str] = mapped_column(String(20), default="active", server_default="active")
    next_item_number: Mapped[int] = mapped_column(Integer, default=1)

    companies: Mapped[list[Company]] = relationship(secondary="project_company")

    __table_args__ = (CheckConstraint("next_item_number >= 1", name="ck_project_next_item"),)


class ProjectCompany(Base):
    __tablename__ = "project_company"

    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("project.id"), primary_key=True)
    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("company.id"), primary_key=True)


class ProjectMember(Base):
    __tablename__ = "project_member"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_id)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("app_user.id"), index=True)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("project.id"), index=True)
    role_id: Mapped[int] = mapped_column(ForeignKey("role.id"), default=ROLE_IDS[RoleKey.collaborator])
    joined_date: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    # Members are removed softly: their history and authorship must stay resolvable.
    removed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    user: Mapped[User] = relationship(lazy="joined")

    __table_args__ = (UniqueConstraint("user_id", "project_id", name="uq_member_user_project"),)

    @property
    def role(self) -> RoleKey:
        return ROLE_KEYS[self.role_id]


class Drawing(Base):
    __tablename__ = "drawing"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_id)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("project.id"), index=True)
    drawing_name: Mapped[str] = mapped_column(String(120))
    sheet_number: Mapped[str | None] = mapped_column(String(20))
    file_path: Mapped[str] = mapped_column(String(512))  # object-storage key, never a public URL
    thumbnail_path: Mapped[str | None] = mapped_column(String(512))
    page_count: Mapped[int] = mapped_column(Integer)
    file_size_bytes: Mapped[int] = mapped_column(BigInteger)
    upload_date: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    uploaded_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("project_member.id"))
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False)

    __table_args__ = (
        CheckConstraint("page_count >= 1", name="ck_drawing_pages"),
        CheckConstraint("file_size_bytes <= 104857600", name="ck_drawing_size"),
    )


class DrawingPin(Base):
    __tablename__ = "drawing_pin"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_id)
    drawing_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("drawing.id"), index=True)
    page_number: Mapped[int] = mapped_column(Integer, default=1)
    x_position: Mapped[Decimal] = mapped_column(Numeric(7, 6))
    y_position: Mapped[Decimal] = mapped_column(Numeric(7, 6))
    color: Mapped[str] = mapped_column(String(7), default=STATUS_COLOR[ItemStatus.open])

    drawing: Mapped[Drawing] = relationship(lazy="joined")

    __table_args__ = (
        CheckConstraint("x_position >= 0 AND x_position <= 1", name="ck_pin_x"),
        CheckConstraint("y_position >= 0 AND y_position <= 1", name="ck_pin_y"),
        CheckConstraint("page_number >= 1", name="ck_pin_page"),
    )


class PunchItem(Base):
    __tablename__ = "punch_item"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_id)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("project.id"), index=True)
    pin_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("drawing_pin.id"), unique=True)  # BR-01
    item_number: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(100))
    description: Mapped[str | None] = mapped_column(Text)
    category: Mapped[Category] = mapped_column(_enum(Category, "item_category"))
    location: Mapped[str | None] = mapped_column(String(120))
    status: Mapped[ItemStatus] = mapped_column(_enum(ItemStatus, "item_status"), default=ItemStatus.open)
    priority: Mapped[Priority] = mapped_column(_enum(Priority, "item_priority"), default=Priority.medium)
    due_date: Mapped[date | None] = mapped_column(Date)
    assigned_to: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("project_member.id"), index=True)
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("project_member.id"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    submitted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)  # last Submit for Review
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)  # when an Admin closed it
    closed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("project_member.id"))
    version: Mapped[int] = mapped_column(Integer, default=1)
    is_voided: Mapped[bool] = mapped_column(Boolean, default=False)
    void_reason: Mapped[str | None] = mapped_column(String(500))

    pin: Mapped[DrawingPin] = relationship(lazy="joined")
    assignee: Mapped[ProjectMember | None] = relationship(foreign_keys=[assigned_to], lazy="joined")
    creator: Mapped[ProjectMember] = relationship(foreign_keys=[created_by], lazy="joined")
    closer: Mapped[ProjectMember | None] = relationship(foreign_keys=[closed_by], lazy="joined")

    __table_args__ = (
        UniqueConstraint("project_id", "item_number", name="uq_item_number"),
        Index("ix_item_project_status", "project_id", "status"),
    )


class Media(Base):
    """SRS 6.2.10 "Photo": photos and videos share one table."""

    __tablename__ = "media"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_id)
    punch_item_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("punch_item.id"), index=True)
    file_path: Mapped[str] = mapped_column(String(512))
    media_type: Mapped[MediaType] = mapped_column(_enum(MediaType, "media_type"), default=MediaType.image)
    content_type: Mapped[str] = mapped_column(String(100))
    file_size_bytes: Mapped[int] = mapped_column(BigInteger)
    original_name: Mapped[str | None] = mapped_column(String(255))
    upload_date: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    uploaded_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("project_member.id"))
    removed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    uploader: Mapped[ProjectMember] = relationship(lazy="joined")


class ActivityHistory(Base):
    """Append-only (BR-08). Updates and deletes are refused at the ORM and DB level."""

    __tablename__ = "activity_history"

    id: Mapped[int] = mapped_column(BigId, primary_key=True, autoincrement=True)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("project.id"), index=True)
    punch_item_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("punch_item.id"), index=True)
    project_member_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("project_member.id"))
    action: Mapped[Action] = mapped_column(_enum(Action, "activity_action"))
    timestamp: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    details: Mapped[dict | None] = mapped_column(JSONType)

    actor: Mapped[ProjectMember | None] = relationship(lazy="joined")


@event.listens_for(ActivityHistory, "before_update")
def _history_no_update(*_):
    raise RuntimeError("Activity history is append-only (BR-08)")


@event.listens_for(ActivityHistory, "before_delete")
def _history_no_delete(*_):
    raise RuntimeError("Activity history is append-only (BR-08)")


class Comment(Base):
    __tablename__ = "comment"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_id)
    punch_item_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("punch_item.id"), index=True)
    author_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("project_member.id"))
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    edited_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    author: Mapped[ProjectMember] = relationship(lazy="joined")


class Markup(Base):
    __tablename__ = "markup"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_id)
    drawing_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("drawing.id"), index=True)
    page_number: Mapped[int] = mapped_column(Integer, default=1)
    punch_item_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("punch_item.id"))
    markup_type: Mapped[MarkupType] = mapped_column(_enum(MarkupType, "markup_type"))
    geometry: Mapped[dict] = mapped_column(JSONType)
    color: Mapped[str] = mapped_column(String(7), default="#1D4ED8")
    stroke_width: Mapped[int] = mapped_column(SmallInteger, default=2)
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("project_member.id"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    removed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class Notification(Base):
    __tablename__ = "notification"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_id)
    recipient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("app_user.id"), index=True)
    project_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("project.id"))
    punch_item_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("punch_item.id"))
    export_job_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("export_job.id"))
    type: Mapped[NotificationType] = mapped_column(_enum(NotificationType, "notification_type"))
    message: Mapped[str] = mapped_column(String(500))
    is_read: Mapped[bool] = mapped_column(Boolean, default=False)
    read_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    emailed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # pending -> sent | skipped (user opted out, SRS 4.12.3) | failed (after retries)
    email_state: Mapped[str] = mapped_column(String(10), default="pending", index=True)
    email_subject: Mapped[str | None] = mapped_column(String(200))
    email_body: Mapped[str | None] = mapped_column(Text)


class AuthToken(Base):
    """Single-use emailed tokens for password reset and invitations. Only hashes are stored."""

    __tablename__ = "auth_token"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_id)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("app_user.id"), index=True)
    purpose: Mapped[TokenPurpose] = mapped_column(_enum(TokenPurpose, "token_purpose"))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    used_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class RefreshToken(Base):
    __tablename__ = "refresh_token"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_id)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("app_user.id"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    revoked_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class ExportJob(Base):
    __tablename__ = "export_job"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_id)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("project.id"), index=True)
    requested_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("app_user.id"))
    kind: Mapped[ExportKind] = mapped_column(_enum(ExportKind, "export_kind"))
    format: Mapped[ExportFormat] = mapped_column(_enum(ExportFormat, "export_format"))
    params: Mapped[dict] = mapped_column(JSONType, default=dict)
    status: Mapped[JobStatus] = mapped_column(_enum(JobStatus, "job_status"), default=JobStatus.queued)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    item_count: Mapped[int] = mapped_column(Integer, default=0)
    file_path: Mapped[str | None] = mapped_column(String(512))
    file_name: Mapped[str | None] = mapped_column(String(255))
    error: Mapped[str | None] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    expires_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class ReminderLog(Base):
    """Guarantees each due-soon/overdue reminder is sent only once (SRS 8.5.3)."""

    __tablename__ = "reminder_log"

    id: Mapped[int] = mapped_column(BigId, primary_key=True, autoincrement=True)
    punch_item_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("punch_item.id"))
    kind: Mapped[str] = mapped_column(String(20))
    due_date: Mapped[date] = mapped_column(Date)
    sent_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    __table_args__ = (UniqueConstraint("punch_item_id", "kind", "due_date", name="uq_reminder_once"),)
