"""Punch items, comments, media, and item history (SRS 4.5–4.6, 4.8–4.11, 4.13)."""

import uuid
from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, Query
from sqlalchemy import func, select

from ..deps import DB, CurrentUser, active_membership, item_context, project_context
from ..errors import ApiError, forbidden, not_found
from ..models import (
    Action,
    ActivityHistory,
    Category,
    Comment,
    ItemStatus,
    Media,
    MediaType,
    NotificationType,
    Priority,
    Project,
    RoleKey,
    utcnow,
)
from ..permissions import Perm
from ..schemas import (
    CommentIn,
    CommentOut,
    CommentPatch,
    HistoryOut,
    ItemCreateIn,
    ItemDetailOut,
    ItemListOut,
    ItemPatch,
    MediaConfirmIn,
    MediaOut,
    StatusChangeIn,
    UploadUrlIn,
    UploadUrlOut,
    VoidIn,
)
from ..serializers import item_detail_out, items_out, media_out, person_out
from ..services import activity
from ..services import items as item_service
from ..services.notify import item_label, notify
from ..services.queries import apply_sort, filtered_items, parse_csv
from ..services.visibility import active_memberships, scope_clause
from ..storage import get_storage, new_key
from .projects import history_out

router = APIRouter(tags=["punch items"])

MB = 1024 * 1024
MEDIA_TYPES = {
    "image/jpeg": (MediaType.image, ".jpg", 25 * MB),
    "image/png": (MediaType.image, ".png", 25 * MB),
    "image/heic": (MediaType.image, ".heic", 25 * MB),
    "image/heif": (MediaType.image, ".heic", 25 * MB),
    "video/mp4": (MediaType.video, ".mp4", 200 * MB),
    "video/quicktime": (MediaType.video, ".mov", 200 * MB),
}
EXTENSION_TYPES = {
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".heic": "image/heic",
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
}
MAX_PHOTOS = 10  # SRS 4.6.1
COMMENT_EDIT_WINDOW = timedelta(minutes=15)  # SRS 4.10.3


@router.get("/projects/{project_id}/punch-items", response_model=ItemListOut)
def list_items(
    project_id: uuid.UUID,
    user: CurrentUser,
    db: DB,
    status: str | None = None,
    category: str | None = None,
    priority: str | None = None,
    assignee_id: uuid.UUID | None = None,
    unassigned: bool = False,
    drawing_id: uuid.UUID | None = None,
    due_from: date | None = None,
    due_to: date | None = None,
    overdue: bool | None = None,
    q: str | None = Query(default=None, max_length=200),
    include_voided: bool = False,
    sort: str = "item_number",
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
):
    """Filter by status, category, priority, assignee, drawing, due range, and overdue; keyword
    search over number, title, description, and location; sortable (SRS 4.11.1–4.11.3)."""
    ctx = project_context(db, user, project_id)
    query = filtered_items(
        ctx.project.id,
        status=parse_csv(status, ItemStatus),
        category=parse_csv(category, Category),
        priority=parse_csv(priority, Priority),
        assignee_id=user.id if ctx.role == RoleKey.collaborator else assignee_id,
        unassigned=unassigned,
        drawing_id=drawing_id,
        due_from=due_from,
        due_to=due_to,
        overdue=overdue,
        q=q,
        include_voided=include_voided,
    )
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    items = db.scalars(apply_sort(query, sort).limit(limit).offset(offset)).unique().all()
    return ItemListOut(items=items_out(db, list(items)), total=total)


@router.get("/punch-items", response_model=ItemListOut)
def list_visible_items(
    user: CurrentUser,
    db: DB,
    project_id: uuid.UUID | None = None,
    status: str | None = None,
    category: str | None = None,
    priority: str | None = None,
    assignee: Literal["me"] | None = None,
    overdue: bool | None = None,
    due: Literal["soon"] | None = None,
    completed_from: date | None = None,
    q: str | None = Query(default=None, max_length=200),
    sort: str = "due_date",
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
):
    """Items across all my active projects, with the same visibility as each project's list
    (Collaborators see only their assigned items). Dashboard cards link here (SRS 4.11)."""
    memberships = active_memberships(db, user)
    if project_id is not None:
        memberships = [member for member in memberships if member.project_id == project_id]
    query = filtered_items(
        scope=scope_clause(memberships),
        status=parse_csv(status, ItemStatus),
        category=parse_csv(category, Category),
        priority=parse_csv(priority, Priority),
        assignee_id=user.id if assignee == "me" else None,
        overdue=overdue,
        due_soon=due == "soon",
        completed_from=completed_from,
        q=q,
    )
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    items = list(db.scalars(apply_sort(query, sort).limit(limit).offset(offset)).unique().all())
    project_ids = {item.project_id for item in items}
    names = dict(db.execute(select(Project.id, Project.name).where(Project.id.in_(project_ids))).all())
    out = items_out(db, items)
    for row in out:
        row.project_name = names.get(row.project_id)
    return ItemListOut(items=out, total=total)


@router.post("/projects/{project_id}/punch-items", response_model=ItemDetailOut, status_code=201)
def create_item(project_id: uuid.UUID, body: ItemCreateIn, user: CurrentUser, db: DB):
    ctx = project_context(db, user, project_id)
    item = item_service.create_item(db, ctx, body)
    db.commit()
    return item_detail_out(db, item)


@router.get("/punch-items/{item_id}", response_model=ItemDetailOut)
def get_item(item_id: uuid.UUID, user: CurrentUser, db: DB):
    _, item = item_context(db, user, item_id)
    return item_detail_out(db, item)


@router.patch("/punch-items/{item_id}", response_model=ItemDetailOut)
def update_item(item_id: uuid.UUID, body: ItemPatch, user: CurrentUser, db: DB):
    ctx, item = item_context(db, user, item_id)
    item_service.update_item(db, ctx, item, body)
    db.commit()
    return item_detail_out(db, item)


@router.patch("/punch-items/{item_id}/status", response_model=ItemDetailOut)
def change_status(item_id: uuid.UUID, body: StatusChangeIn, user: CurrentUser, db: DB):
    ctx, item = item_context(db, user, item_id)
    item_service.change_status(db, ctx, item, body)
    db.commit()
    return item_detail_out(db, item)


@router.post("/punch-items/{item_id}/void", response_model=ItemDetailOut)
def void_item(item_id: uuid.UUID, body: VoidIn, user: CurrentUser, db: DB):
    ctx, item = item_context(db, user, item_id)
    item_service.void_item(db, ctx, item, body.reason)
    db.commit()
    return item_detail_out(db, item)


@router.get("/punch-items/{item_id}/history", response_model=list[HistoryOut])
def item_history(item_id: uuid.UUID, user: CurrentUser, db: DB):
    """Timeline, newest first (SRS 4.13.2)."""
    _, item = item_context(db, user, item_id)
    entries = db.scalars(
        select(ActivityHistory).where(ActivityHistory.punch_item_id == item.id).order_by(ActivityHistory.id.desc())
    ).all()
    return [history_out(entry, {item.id: item.item_number}) for entry in entries]


# ----- Comments ---------------------------------------------------------------------------


def _comment_out(comment: Comment) -> CommentOut:
    return CommentOut(
        id=comment.id,
        punch_item_id=comment.punch_item_id,
        author=person_out(comment.author),
        body=comment.body,
        created_at=comment.created_at,
        edited_at=comment.edited_at,
        is_edited=comment.edited_at is not None,
    )


@router.get("/punch-items/{item_id}/comments", response_model=list[CommentOut])
def list_comments(item_id: uuid.UUID, user: CurrentUser, db: DB):
    """In time order (SRS 4.10.1)."""
    _, item = item_context(db, user, item_id)
    rows = db.scalars(select(Comment).where(Comment.punch_item_id == item.id).order_by(Comment.created_at, Comment.id))
    return [_comment_out(comment) for comment in rows]


@router.post("/punch-items/{item_id}/comments", response_model=CommentOut, status_code=201)
def add_comment(item_id: uuid.UUID, body: CommentIn, user: CurrentUser, db: DB):
    ctx, item = item_context(db, user, item_id)
    ctx.require(Perm.item_media_comment)
    ctx.require_writable()
    mentioned = []
    for mention_id in dict.fromkeys(body.mention_user_ids):
        member = active_membership(db, mention_id, item.project_id)
        if not member:
            raise ApiError(422, "mention_not_member", "You can only mention members of this project.")
        mentioned.append(member.user)
    comment = Comment(punch_item_id=item.id, author_id=ctx.member.id, body=body.body.strip())
    db.add(comment)
    db.flush()
    activity.log(
        db,
        project_id=item.project_id,
        item_id=item.id,
        action=Action.commented,
        actor=ctx.member,
        details={"comment_id": comment.id, "mentions": [m.id for m in mentioned]},
    )
    snippet = body.body.strip()[:80]
    notify(
        db,
        recipients=mentioned,
        type=NotificationType.mentioned,
        message=f"{user.full_name} mentioned you on {item_label(item)}",
        actor=user,
        project=ctx.project,
        item=item,
        change=f'"{snippet}"',
    )
    mentioned_ids = {m.id for m in mentioned}
    others = [m.user for m in (item.creator, item.assignee) if m and m.user_id not in mentioned_ids]
    notify(
        db,
        recipients=others,
        type=NotificationType.commented,
        message=f"{user.full_name} commented on {item_label(item)}",
        actor=user,
        project=ctx.project,
        item=item,
        change=f'"{snippet}"',
    )
    item.updated_at = utcnow()
    db.commit()
    return _comment_out(comment)


@router.patch("/comments/{comment_id}", response_model=CommentOut)
def edit_comment(comment_id: uuid.UUID, body: CommentPatch, user: CurrentUser, db: DB):
    """Authors may edit within 15 minutes; edits are labeled (SRS 4.10.3)."""
    comment = db.get(Comment, comment_id)
    if not comment:
        raise not_found("comment")
    ctx, item = item_context(db, user, comment.punch_item_id)
    ctx.require_writable()
    if comment.author.user_id != user.id:
        raise forbidden("Only the author can edit a comment.")
    if utcnow() - comment.created_at > COMMENT_EDIT_WINDOW:
        raise ApiError(409, "edit_window_closed", "Comments can be edited for 15 minutes after posting.")
    old = comment.body
    comment.body = body.body.strip()
    comment.edited_at = utcnow()
    activity.log(
        db,
        project_id=item.project_id,
        item_id=item.id,
        action=Action.comment_edited,
        actor=ctx.member,
        details={"comment_id": comment.id, "changes": {"body": [old, comment.body]}},
    )
    db.commit()
    return _comment_out(comment)


# ----- Media ------------------------------------------------------------------------------


def _photo_count(db, item_id: uuid.UUID) -> int:
    return db.scalar(
        select(func.count())
        .select_from(Media)
        .where(Media.punch_item_id == item_id, Media.media_type == MediaType.image, Media.removed_at.is_(None))
    )


@router.post("/punch-items/{item_id}/media/upload-url", response_model=UploadUrlOut)
def media_upload_url(item_id: uuid.UUID, body: UploadUrlIn, user: CurrentUser, db: DB):
    """Validate type and size up front, then issue a 15-minute pre-signed URL (SRS 4.6.4)."""
    ctx, item = item_context(db, user, item_id)
    ctx.require(Perm.item_media_comment)
    ctx.require_writable()
    spec = MEDIA_TYPES.get(body.content_type.lower())
    if not spec:
        raise ApiError(422, "file_type", "Photos must be JPEG, PNG, or HEIC. Videos must be MP4 or MOV.")
    media_type, extension, limit = spec
    if body.size_bytes > limit:
        raise ApiError(
            422,
            "file_too_large",
            "Photos must be 25 MB or smaller."
            if media_type == MediaType.image
            else "Videos must be 200 MB or smaller.",
        )
    if media_type == MediaType.image and _photo_count(db, item.id) >= MAX_PHOTOS:
        raise ApiError(409, "photo_limit", "Maximum of 10 photos per item.")
    key = new_key(f"media/{item.project_id}/{item.id}", extension)
    url, expires = get_storage().presign_put(key, EXTENSION_TYPES[extension], limit)
    return UploadUrlOut(
        upload_url=url, headers={"Content-Type": EXTENSION_TYPES[extension]}, key=key, expires_at=expires
    )


MAGIC = {
    "image/jpeg": lambda b: b.startswith(b"\xff\xd8\xff"),
    "image/png": lambda b: b.startswith(b"\x89PNG\r\n\x1a\n"),
    "image/heic": lambda b: b[4:8] == b"ftyp",
    "video/mp4": lambda b: b[4:8] == b"ftyp",
    "video/quicktime": lambda b: b[4:8] in (b"ftyp", b"moov", b"wide", b"mdat", b"free"),
}


@router.post("/punch-items/{item_id}/media", response_model=MediaOut, status_code=201)
def confirm_media(item_id: uuid.UUID, body: MediaConfirmIn, user: CurrentUser, db: DB):
    """Media appears only after the upload is confirmed (SRS 4.6.4, 8.2.3)."""
    ctx, item = item_context(db, user, item_id)
    ctx.require(Perm.item_media_comment)
    ctx.require_writable()
    prefix = f"media/{item.project_id}/{item.id}/"
    extension = "." + body.key.rsplit(".", 1)[-1] if "." in body.key else ""
    content_type = EXTENSION_TYPES.get(extension)
    if (
        not body.key.startswith(prefix)
        or not content_type
        or db.scalar(select(Media.id).where(Media.file_path == body.key))
    ):
        raise ApiError(422, "upload_invalid", "This upload does not belong to the item.")
    media_type, _, limit = MEDIA_TYPES[content_type]
    storage = get_storage()
    size = storage.size(body.key)
    if size is None:
        raise ApiError(409, "upload_missing", "Upload failed, retry?")
    head = storage.read(body.key)[:16]
    if size > limit or not MAGIC[content_type](head):
        storage.delete(body.key)
        raise ApiError(422, "file_type", "The uploaded file doesn't match its type or is too large.")
    if media_type == MediaType.image and _photo_count(db, item.id) >= MAX_PHOTOS:
        storage.delete(body.key)
        raise ApiError(409, "photo_limit", "Maximum of 10 photos per item.")
    media = Media(
        punch_item_id=item.id,
        file_path=body.key,
        media_type=media_type,
        content_type=content_type,
        file_size_bytes=size,
        original_name=body.file_name,
        uploaded_by=ctx.member.id,
    )
    db.add(media)
    db.flush()
    activity.log(
        db,
        project_id=item.project_id,
        item_id=item.id,
        action=Action.media_added,
        actor=ctx.member,
        details={"media_id": media.id, "media_type": media_type, "name": body.file_name},
    )
    item.updated_at = utcnow()
    db.commit()
    db.refresh(media)
    return media_out(media)


@router.delete("/media/{media_id}", status_code=204)
def remove_media(media_id: uuid.UUID, user: CurrentUser, db: DB):
    """The uploader or an Admin may remove media; the removal is logged (SRS 4.6.5)."""
    media = db.get(Media, media_id)
    if not media or media.removed_at:
        raise not_found("media")
    ctx, item = item_context(db, user, media.punch_item_id)
    ctx.require_writable()
    if media.uploaded_by != ctx.member.id and ctx.role != RoleKey.admin:
        raise forbidden("Only the uploader or an Admin can remove this file.")
    media.removed_at = utcnow()
    activity.log(
        db,
        project_id=item.project_id,
        item_id=item.id,
        action=Action.media_removed,
        actor=ctx.member,
        details={"media_id": media.id, "name": media.original_name},
    )
    db.commit()
    get_storage().delete(media.file_path)
