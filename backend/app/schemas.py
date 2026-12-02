"""Request and response bodies. Field names match the frontend contract (frontend spec Section 11)."""

import re
import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from email_validator import EmailNotValidError, validate_email
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator
from pydantic_core import PydanticCustomError

from .models import (
    Category,
    CompanyType,
    ExportFormat,
    ExportKind,
    ItemStatus,
    JobStatus,
    MarkupType,
    MediaType,
    NotificationType,
    Priority,
    RoleKey,
)


def _password_policy(value: str) -> str:
    """SRS 4.1.2: at least 12 characters with at least one letter and one number."""
    if len(value) < 12 or not re.search(r"[A-Za-z]", value) or not re.search(r"[0-9]", value):
        raise PydanticCustomError("password_policy", "Use at least 12 characters, with a letter and a number.")
    return value


def _email(value: str) -> str:
    """Syntax check only. Campus test domains such as umbc.test must be accepted."""
    try:
        return validate_email(value.strip(), check_deliverability=False, test_environment=True).normalized.lower()
    except EmailNotValidError:
        raise PydanticCustomError("email", "Enter an email like name@umbc.edu.") from None


EmailStr = Annotated[str, Field(min_length=3, max_length=254), AfterValidator(_email)]
NewPassword = Annotated[str, Field(max_length=256), AfterValidator(_password_policy)]
HexColor = Annotated[str, Field(pattern=r"^#[0-9A-Fa-f]{6}$")]
Ratio = Annotated[float, Field(ge=0.0, le=1.0)]


class Model(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ----- Auth and users ---------------------------------------------------------------------


class CompanyOut(Model):
    id: uuid.UUID
    name: str
    type: CompanyType


class CompanyIn(StrictModel):
    name: str = Field(min_length=1, max_length=120)
    type: CompanyType
    contact_info: str | None = Field(default=None, max_length=255)


class CurrentUserOut(Model):
    id: uuid.UUID
    first_name: str
    last_name: str
    email: str
    company: CompanyOut
    can_create_projects: bool


class LoginIn(StrictModel):
    email: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=256)


class LoginOut(BaseModel):
    access_token: str
    expires_in: int
    user: CurrentUserOut


class RefreshOut(BaseModel):
    access_token: str
    expires_in: int


class ResetRequestIn(StrictModel):
    email: EmailStr


class ResetConfirmIn(StrictModel):
    token: str = Field(min_length=1, max_length=200)
    new_password: NewPassword


class InvitationAcceptIn(StrictModel):
    token: str = Field(min_length=1, max_length=200)
    password: NewPassword


class ProfileIn(StrictModel):
    first_name: str | None = Field(default=None, min_length=1, max_length=50)
    last_name: str | None = Field(default=None, min_length=1, max_length=50)


class PasswordChangeIn(StrictModel):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: NewPassword


class NotificationPreferences(BaseModel):
    """Email on/off per notification type. In-app notifications cannot be turned off."""

    email: dict[NotificationType, bool]


class UserAdminIn(StrictModel):
    is_active: bool


class UserSummary(Model):
    id: uuid.UUID
    first_name: str
    last_name: str
    email: str
    company: CompanyOut
    is_active: bool


# ----- Projects and members ---------------------------------------------------------------


class ProjectCounts(BaseModel):
    open: int
    in_progress: int
    ready_for_review: int  # the Pending Review count Admins see (SCRUM-121)
    closed: int
    overdue: int
    total: int


class ProjectAccess(BaseModel):
    can_view_drawings: bool
    can_read_reports: bool


class ProjectSummaryOut(BaseModel):
    start_date: date | None = None
    end_date: date | None = None
    id: uuid.UUID
    name: str
    description: str | None = None
    location: str | None
    is_archived: bool
    status: Literal["planned", "active", "on_hold", "completed"]
    my_role: RoleKey
    access: ProjectAccess
    counts: ProjectCounts
    thumbnail_url: str | None
    updated_at: datetime


class ProjectIn(StrictModel):
    start_date: date | None = None
    end_date: date | None = None
    status: Literal["planned", "active", "on_hold", "completed"] = "active"
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    location: str | None = Field(default=None, max_length=255)
    company_ids: list[uuid.UUID] = []


class ProjectPatch(StrictModel):
    start_date: date | None = None
    end_date: date | None = None
    status: Literal["planned", "active", "on_hold", "completed"] | None = None
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    location: str | None = Field(default=None, max_length=255)
    company_ids: list[uuid.UUID] | None = None
    is_archived: bool | None = None


class ProjectDetailOut(ProjectSummaryOut):
    companies: list[CompanyOut]
    created_date: datetime


class MemberOut(BaseModel):
    id: uuid.UUID  # project_member id
    user_id: uuid.UUID
    first_name: str
    last_name: str
    email: str
    company: CompanyOut
    role: RoleKey
    joined_date: datetime
    is_active: bool
    invitation_pending: bool


class MemberAddIn(StrictModel):
    user_id: uuid.UUID
    role: RoleKey = RoleKey.collaborator


class MemberInviteIn(StrictModel):
    """SRS 4.1.1: first name, last name, email, company, and project role."""

    first_name: str = Field(min_length=1, max_length=50)
    last_name: str = Field(min_length=1, max_length=50)
    email: EmailStr
    company_id: uuid.UUID
    role: RoleKey = RoleKey.collaborator


class MemberPatch(StrictModel):
    role: RoleKey


# ----- Drawings, pins, markups ------------------------------------------------------------


class UploadUrlIn(StrictModel):
    file_name: str = Field(min_length=1, max_length=255)
    content_type: str = Field(min_length=1, max_length=100)
    size_bytes: int = Field(gt=0)


class UploadUrlOut(BaseModel):
    upload_url: str
    method: Literal["PUT"] = "PUT"
    headers: dict[str, str]
    key: str
    expires_at: datetime


class DrawingConfirmIn(StrictModel):
    key: str = Field(min_length=1, max_length=512)
    name: str = Field(min_length=1, max_length=120)
    sheet_number: str | None = Field(default=None, max_length=20)


class DrawingPatch(StrictModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    sheet_number: str | None = Field(default=None, max_length=20)
    is_archived: bool | None = None


class DrawingOut(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    name: str
    sheet_number: str | None
    page_count: int
    file_size_bytes: int
    upload_date: datetime
    uploaded_by: str
    is_archived: bool
    thumbnail_url: str | None
    item_count: int


class PinOut(BaseModel):
    id: uuid.UUID
    drawing_id: uuid.UUID
    page_number: int
    x: float
    y: float
    color: str
    punch_item_id: uuid.UUID | None
    item_number: int | None
    status: ItemStatus | None
    is_overdue: bool


class DrawingDetailOut(DrawingOut):
    file_url: str
    pins: list[PinOut]


class PinIn(StrictModel):
    drawing_id: uuid.UUID
    page_number: int = Field(default=1, ge=1)
    x: Ratio
    y: Ratio


class PinMoveIn(StrictModel):
    page_number: int | None = Field(default=None, ge=1)
    x: Ratio
    y: Ratio


# Red, orange, and green are reserved for status (SRS 7.1.4), so markups use other hues.
MARKUP_COLORS = {"#1D4ED8", "#7C3AED", "#DB2777", "#0891B2", "#111111", "#FDB515"}
STROKE_WIDTHS = {1, 2, 4}


def _preset_color(value: str) -> str:
    if value.upper() not in MARKUP_COLORS:
        raise ValueError(f"Use one of the preset colors: {', '.join(sorted(MARKUP_COLORS))}.")
    return value.upper()


def _preset_width(value: int) -> int:
    if value not in STROKE_WIDTHS:
        raise ValueError("Stroke width must be 1, 2, or 4.")
    return value


def _ratio_geometry(value: dict) -> dict:
    def check(node):
        if isinstance(node, dict):
            for key, item in node.items():
                if key in {"x", "y", "x1", "y1", "x2", "y2", "w", "h"}:
                    if not isinstance(item, (int, float)) or not 0 <= item <= 1:
                        raise ValueError("Markup coordinates must be ratios from 0.0 to 1.0.")
                else:
                    check(item)
        elif isinstance(node, list):
            for item in node:
                check(item)

    check(value)
    return value


class _MarkupChecks(StrictModel):
    """Shared by new markups and edits, so a bad color or width on PATCH is a 422, not a 500."""

    @field_validator("color", check_fields=False)
    @classmethod
    def check_color(cls, value: str | None) -> str | None:
        return None if value is None else _preset_color(value)

    @field_validator("stroke_width", check_fields=False)
    @classmethod
    def check_width(cls, value: int | None) -> int | None:
        return None if value is None else _preset_width(value)

    @field_validator("geometry", check_fields=False)
    @classmethod
    def check_geometry(cls, value: dict | None) -> dict | None:
        return None if value is None else _ratio_geometry(value)


class MarkupIn(_MarkupChecks):
    page_number: int = Field(default=1, ge=1)
    punch_item_id: uuid.UUID | None = None
    markup_type: MarkupType
    geometry: dict
    color: HexColor = "#1D4ED8"
    stroke_width: int = 2


class MarkupPatch(_MarkupChecks):
    geometry: dict | None = None
    color: HexColor | None = None
    stroke_width: int | None = None


class MarkupOut(BaseModel):
    id: uuid.UUID
    drawing_id: uuid.UUID
    page_number: int
    punch_item_id: uuid.UUID | None
    markup_type: MarkupType
    geometry: dict
    color: str
    stroke_width: int
    created_by: uuid.UUID
    created_at: datetime


# ----- Punch items ------------------------------------------------------------------------


class PersonOut(BaseModel):
    id: uuid.UUID  # user id
    member_id: uuid.UUID
    name: str
    company: str
    role: RoleKey


class ItemCreateIn(StrictModel):
    """Title, category, and the pin location are required (BR-01, BR-02)."""

    title: str = Field(min_length=1, max_length=100)
    category: Category
    description: str | None = Field(default=None, max_length=2000)
    location: str | None = Field(default=None, max_length=120)
    priority: Priority = Priority.medium
    due_date: date | None = None
    assignee_id: uuid.UUID | None = None  # user id of a project member
    pin: PinIn

    @field_validator("title")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Enter a title.")
        return value.strip()


class ItemPatch(StrictModel):
    version: int
    title: str | None = Field(default=None, min_length=1, max_length=100)
    category: Category | None = None
    description: str | None = Field(default=None, max_length=2000)
    location: str | None = Field(default=None, max_length=120)
    priority: Priority | None = None
    due_date: date | None = None
    assignee_id: uuid.UUID | None = None


class StatusChangeIn(StrictModel):
    version: int
    status: ItemStatus
    reason: str | None = Field(default=None, max_length=1000)  # required to reject or reopen
    note: str | None = Field(default=None, max_length=1000)  # optional note on Submit for Review (4.9.3)


class VoidIn(StrictModel):
    reason: str = Field(min_length=1, max_length=500)


class MediaOut(BaseModel):
    id: uuid.UUID
    media_type: MediaType
    content_type: str
    file_size_bytes: int
    original_name: str | None
    url: str
    upload_date: datetime
    uploaded_by: PersonOut


class ItemOut(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    item_number: int
    title: str
    description: str | None
    category: Category
    location: str | None
    status: ItemStatus
    priority: Priority
    due_date: date | None
    is_overdue: bool
    assignee_id: uuid.UUID | None
    assignee: PersonOut | None
    created_by: PersonOut
    created_at: datetime
    updated_at: datetime
    submitted_at: datetime | None  # last Submit for Review (SCRUM-89)
    completed_at: datetime | None  # when an Admin approved and closed it
    closed_by: PersonOut | None
    version: int
    is_voided: bool
    void_reason: str | None
    pin: PinOut | None
    drawing: dict | None
    media_count: int
    comment_count: int
    project_name: str | None = None  # set by the cross-project list (GET /punch-items)


class ItemDetailOut(ItemOut):
    media: list[MediaOut]


class ItemListOut(BaseModel):
    items: list[ItemOut]
    total: int


class AssignedItemOut(BaseModel):
    """Frontend `AssignedItem` (GET /me/punch-items)."""

    id: uuid.UUID
    assignee_id: uuid.UUID | None
    project_id: uuid.UUID
    project_name: str
    item_number: int
    title: str
    status: ItemStatus
    priority: Priority
    category: Category
    location: str | None
    due_date: date | None
    drawing: dict | None


class MediaConfirmIn(StrictModel):
    key: str = Field(min_length=1, max_length=512)
    file_name: str | None = Field(default=None, max_length=255)


class CommentIn(StrictModel):
    body: str = Field(min_length=1, max_length=1000)
    mention_user_ids: list[uuid.UUID] = []


class CommentPatch(StrictModel):
    body: str = Field(min_length=1, max_length=1000)


class CommentOut(BaseModel):
    id: uuid.UUID
    punch_item_id: uuid.UUID
    author: PersonOut
    body: str
    created_at: datetime
    edited_at: datetime | None
    is_edited: bool


class HistoryOut(BaseModel):
    id: int
    punch_item_id: uuid.UUID | None
    item_number: int | None = None
    action: str
    actor: PersonOut | None
    timestamp: datetime
    details: dict | None


# ----- Notifications ----------------------------------------------------------------------


class NotificationOut(BaseModel):
    id: uuid.UUID
    type: NotificationType
    is_read: bool
    created_at: datetime
    message: str
    project_id: uuid.UUID | None
    punch_item_id: uuid.UUID | None


class NotificationListOut(BaseModel):
    items: list[NotificationOut]
    unread_count: int


class NotificationPatch(StrictModel):
    is_read: Literal[True]


class WorkTrendPoint(BaseModel):
    date: date
    added: int
    pending: int


class WorkTrendsOut(BaseModel):
    points: list[WorkTrendPoint]


# ----- Dashboard --------------------------------------------------------------------------


class ActivityItemRef(BaseModel):
    id: uuid.UUID
    number: int
    title: str


class ActivityProjectRef(BaseModel):
    id: uuid.UUID
    name: str


class ActivityEntryOut(BaseModel):
    """One activity_history entry, normalized for display (SRS 4.13)."""

    id: int
    action: str
    actor: PersonOut | None
    item: ActivityItemRef
    project: ActivityProjectRef
    timestamp: datetime
    change: dict


class ActivityListOut(BaseModel):
    entries: list[ActivityEntryOut]
    next_before_id: int | None


class DashboardSummary(BaseModel):
    """Each count equals the total of GET /punch-items with the filter named alongside it."""

    projects: int  # active (non-archived) projects I belong to
    archived_projects: int
    open: int  # status=open,in_progress
    assigned_to_me: int  # assignee=me&status=open,in_progress
    my_overdue: int  # assignee=me&overdue=true
    overdue: int  # overdue=true (BR-07)
    due_soon: int  # due=soon: due today or tomorrow, Open or In progress
    completed_this_week: int  # status=closed&completed_from=week_start
    week_start: date


class AttentionItemOut(AssignedItemOut):
    is_mine: bool
    is_overdue: bool
    days_overdue: int
    assignee_name: str | None


class VisibleTrendPoint(BaseModel):
    date: date
    added: int
    open: int
    completed: int


class DashboardOut(BaseModel):
    generated_at: datetime
    today: date
    summary: DashboardSummary
    attention: list[AttentionItemOut]
    attention_total: int
    recent_projects: list[ProjectSummaryOut]
    trends: list[VisibleTrendPoint]
    activity: list[ActivityEntryOut]


# ----- Exports ----------------------------------------------------------------------------


class ExportFilters(StrictModel):
    status: list[ItemStatus] | None = None
    category: list[Category] | None = None
    priority: list[Priority] | None = None
    assignee_id: uuid.UUID | None = None
    drawing_id: uuid.UUID | None = None
    due_from: date | None = None
    due_to: date | None = None
    created_from: date | None = None
    created_to: date | None = None
    overdue: bool | None = None
    q: str | None = Field(default=None, max_length=200)


class ExportIn(StrictModel):
    kind: ExportKind
    format: ExportFormat = ExportFormat.pdf
    drawing_id: uuid.UUID | None = None  # required for drawing_pdf
    filters: ExportFilters = ExportFilters()
    include_markups: bool = True
    include_photos: bool = True
    order: list[Literal["location", "priority", "due_date", "item_number", "status"]] = ["item_number"]


class ExportOut(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    kind: ExportKind
    format: ExportFormat
    status: JobStatus
    item_count: int
    created_at: datetime
    completed_at: datetime | None
    expires_at: datetime | None
    download_url: str | None
    file_name: str | None
    error: str | None
