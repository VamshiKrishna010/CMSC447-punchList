"""Drawings, pins, and markups (SRS 4.4, 4.5.6, 4.7; Use Case 1)."""

import uuid

from fastapi import APIRouter
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..deps import DB, CurrentUser, drawing_context, item_context, project_context
from ..errors import ApiError, forbidden, not_found
from ..models import (
    Action,
    Drawing,
    DrawingPin,
    Markup,
    ProjectMember,
    PunchItem,
    RoleKey,
    utcnow,
)
from ..permissions import Perm
from ..schemas import (
    DrawingConfirmIn,
    DrawingDetailOut,
    DrawingOut,
    DrawingPatch,
    MarkupIn,
    MarkupOut,
    MarkupPatch,
    PinLinkIn,
    PinMoveIn,
    PinOut,
    UploadUrlIn,
    UploadUrlOut,
)
from ..serializers import pin_out
from ..services import activity
from ..services.pdf_tools import page_count, thumbnail_png
from ..storage import get_storage, new_key

router = APIRouter(tags=["drawings"])

MAX_DRAWING_BYTES = 100 * 1024 * 1024  # BR-10


def _drawing_out(db: Session, drawing: Drawing, counts: dict | None = None) -> DrawingOut:
    if counts is None:
        counts = _item_counts(db, [drawing.id])
    uploader = db.get(ProjectMember, drawing.uploaded_by)
    return DrawingOut(
        id=drawing.id,
        project_id=drawing.project_id,
        name=drawing.drawing_name,
        sheet_number=drawing.sheet_number,
        page_count=drawing.page_count,
        file_size_bytes=drawing.file_size_bytes,
        upload_date=drawing.upload_date,
        uploaded_by=uploader.user.full_name if uploader else "",
        is_archived=drawing.is_archived,
        thumbnail_url=get_storage().presign_get(drawing.thumbnail_path) if drawing.thumbnail_path else None,
        item_count=counts.get(drawing.id, 0),
    )


def _item_counts(db: Session, drawing_ids: list[uuid.UUID], member_id=None) -> dict[uuid.UUID, int]:
    if not drawing_ids:
        return {}
    return dict(
        db.execute(
            select(DrawingPin.drawing_id, func.count())
            .join(PunchItem, PunchItem.pin_id == DrawingPin.id)
            .where(DrawingPin.drawing_id.in_(drawing_ids), PunchItem.is_voided.is_(False))
            .where(PunchItem.assigned_to == member_id if member_id else True)
            .group_by(DrawingPin.drawing_id)
        ).all()
    )


@router.post("/projects/{project_id}/drawings/upload-url", response_model=UploadUrlOut)
def drawing_upload_url(project_id: uuid.UUID, body: UploadUrlIn, user: CurrentUser, db: DB):
    """Step 1 of Use Case 1: validate type and size, then hand out a pre-signed PUT URL."""
    ctx = project_context(db, user, project_id)
    ctx.require(Perm.drawing_manage)
    ctx.require_writable()
    if body.content_type != "application/pdf" or not body.file_name.lower().endswith(".pdf"):
        raise ApiError(422, "file_type", "Drawings must be PDF files.")
    if body.size_bytes > MAX_DRAWING_BYTES:
        raise ApiError(422, "file_too_large", "File is larger than 100 MB.")
    key = new_key(f"drawings/{project_id}", ".pdf")
    url, expires = get_storage().presign_put(key, "application/pdf", MAX_DRAWING_BYTES)
    return UploadUrlOut(upload_url=url, headers={"Content-Type": "application/pdf"}, key=key, expires_at=expires)


@router.post("/projects/{project_id}/drawings", response_model=DrawingOut, status_code=201)
def confirm_drawing(project_id: uuid.UUID, body: DrawingConfirmIn, user: CurrentUser, db: DB):
    """Step 2: the record is created only after the upload is confirmed (SRS 8.2.3)."""
    ctx = project_context(db, user, project_id)
    ctx.require(Perm.drawing_manage)
    ctx.require_writable()
    if not body.key.startswith(f"drawings/{project_id}/") or db.scalar(
        select(Drawing.id).where(Drawing.file_path == body.key)
    ):
        raise ApiError(422, "upload_invalid", "This upload does not belong to the project.")
    storage = get_storage()
    size = storage.size(body.key)
    if size is None:
        raise ApiError(409, "upload_missing", "Upload failed, retry?")
    if size > MAX_DRAWING_BYTES:
        storage.delete(body.key)
        raise ApiError(422, "file_too_large", "File is larger than 100 MB.")
    data = storage.read(body.key)
    pages = page_count(data)
    if pages is None:
        storage.delete(body.key)
        raise ApiError(422, "file_type", "This file is not a readable PDF.")
    thumb_key = None
    thumb = thumbnail_png(data)
    if thumb:
        thumb_key = body.key.removesuffix(".pdf") + "-thumb.png"
        storage.write(thumb_key, thumb, "image/png")
    drawing = Drawing(
        project_id=project_id,
        drawing_name=body.name.strip(),
        sheet_number=body.sheet_number,
        file_path=body.key,
        thumbnail_path=thumb_key,
        page_count=pages,
        file_size_bytes=size,
        uploaded_by=ctx.member.id,
    )
    db.add(drawing)
    db.flush()
    activity.log(
        db,
        project_id=project_id,
        action=Action.drawing_uploaded,
        actor=ctx.member,
        details={"drawing_id": drawing.id, "name": drawing.drawing_name, "pages": pages},
    )
    ctx.project.updated_at = utcnow()
    db.commit()
    return _drawing_out(db, drawing, {})


@router.get("/projects/{project_id}/drawings", response_model=list[DrawingOut])
def list_drawings(project_id: uuid.UUID, user: CurrentUser, db: DB, include_archived: bool = False):
    ctx = project_context(db, user, project_id)
    query = select(Drawing).where(Drawing.project_id == ctx.project.id)
    if not include_archived:
        query = query.where(Drawing.is_archived.is_(False))
    drawings = db.scalars(
        query.order_by(Drawing.sheet_number.is_(None), Drawing.sheet_number, Drawing.drawing_name)
    ).all()
    counts = _item_counts(
        db, [drawing.id for drawing in drawings], ctx.member.id if ctx.role == RoleKey.collaborator else None
    )
    return [_drawing_out(db, drawing, counts) for drawing in drawings]


def drawing_pins(db: Session, drawing_id: uuid.UUID, include_voided: bool = False, member_id=None) -> list[PinOut]:
    query = (
        select(PunchItem).join(DrawingPin, PunchItem.pin_id == DrawingPin.id).where(DrawingPin.drawing_id == drawing_id)
    )
    if not include_voided:
        query = query.where(PunchItem.is_voided.is_(False))
    if member_id:
        query = query.where(PunchItem.assigned_to == member_id)
    return [pin_out(item, item.pin) for item in db.scalars(query.order_by(PunchItem.item_number)).unique()]


@router.get("/drawings/{drawing_id}", response_model=DrawingDetailOut)
def get_drawing(drawing_id: uuid.UUID, user: CurrentUser, db: DB):
    """Viewer payload: a short-lived file URL plus every pin with its status color."""
    ctx, drawing = drawing_context(db, user, drawing_id)
    member_id = ctx.member.id if ctx.role == RoleKey.collaborator else None
    base = _drawing_out(db, drawing, _item_counts(db, [drawing.id], member_id))
    return DrawingDetailOut(
        **base.model_dump(),
        file_url=get_storage().presign_get(drawing.file_path),
        pins=drawing_pins(db, drawing.id, member_id=member_id),
    )


@router.patch("/drawings/{drawing_id}", response_model=DrawingOut)
def update_drawing(drawing_id: uuid.UUID, body: DrawingPatch, user: CurrentUser, db: DB):
    """Rename, set sheet number, archive or restore (SRS 4.4.5, 4.4.6)."""
    ctx, drawing = drawing_context(db, user, drawing_id)
    ctx.require(Perm.drawing_manage)
    ctx.require_writable()
    data = body.model_dump(exclude_unset=True)
    before = {"name": drawing.drawing_name, "sheet_number": drawing.sheet_number, "is_archived": drawing.is_archived}
    if "name" in data and data["name"]:
        drawing.drawing_name = data["name"].strip()
    if "sheet_number" in data:
        drawing.sheet_number = data["sheet_number"]
    if data.get("is_archived") is not None:
        drawing.is_archived = data["is_archived"]
    after = {"name": drawing.drawing_name, "sheet_number": drawing.sheet_number, "is_archived": drawing.is_archived}
    changed = activity.changes(before, after)
    if changed:
        activity.log(
            db,
            project_id=drawing.project_id,
            action=Action.drawing_archived if changed.get("is_archived") == [False, True] else Action.drawing_updated,
            actor=ctx.member,
            details={"drawing_id": drawing.id, "changes": changed},
        )
    db.commit()
    return _drawing_out(db, drawing)


@router.delete("/drawings/{drawing_id}", status_code=204)
def delete_drawing(drawing_id: uuid.UUID, user: CurrentUser, db: DB):
    """Only drawings without punch items can be deleted; others must be archived (BR-09)."""
    ctx, drawing = drawing_context(db, user, drawing_id)
    ctx.require(Perm.drawing_manage)
    ctx.require_writable()
    has_items = db.scalar(select(DrawingPin.id).where(DrawingPin.drawing_id == drawing.id).limit(1))
    if has_items:
        raise ApiError(409, "drawing_has_items", "This drawing has punch items. Archive it instead.")
    for markup in db.scalars(select(Markup).where(Markup.drawing_id == drawing.id)):
        db.delete(markup)
    storage = get_storage()
    activity.log(
        db,
        project_id=drawing.project_id,
        action=Action.drawing_archived,
        actor=ctx.member,
        details={"drawing_id": drawing.id, "name": drawing.drawing_name, "deleted": True},
    )
    db.delete(drawing)
    db.commit()
    storage.delete(drawing.file_path)
    if drawing.thumbnail_path:
        storage.delete(drawing.thumbnail_path)


# ----- Pins -------------------------------------------------------------------------------


@router.post("/drawings/{drawing_id}/pins", response_model=PinOut, status_code=201)
def link_pin(drawing_id: uuid.UUID, body: PinLinkIn, user: CurrentUser, db: DB):
    ctx, drawing = drawing_context(db, user, drawing_id)
    ctx.require(Perm.item_create)
    ctx.require_writable()
    if drawing.is_archived:
        raise ApiError(409, "drawing_archived", "This drawing is archived.")
    item = db.scalar(select(PunchItem).where(PunchItem.id == body.punch_item_id).with_for_update(of=PunchItem))
    if not item or item.project_id != drawing.project_id or item.is_voided:
        raise ApiError(422, "pin_item_project", "Choose an active punch item in this project.")
    if body.page_number > drawing.page_count:
        raise ApiError(422, "validation", "Choose a page in this drawing.")
    if item.pin:
        pin = item.pin
        if (
            pin.drawing_id == drawing.id
            and pin.page_number == body.page_number
            and abs(float(pin.x_position) - body.x) < 0.000001
            and abs(float(pin.y_position) - body.y) < 0.000001
        ):
            return pin_out(item, pin)  # A retry after a lost response is idempotent.
        raise ApiError(409, "pin_exists", "Remove the existing pin before linking another location.")
    pin = DrawingPin(drawing_id=drawing.id, page_number=body.page_number, x_position=body.x, y_position=body.y)
    db.add(pin)
    db.flush()
    changed = db.execute(
        update(PunchItem)
        .where(PunchItem.id == item.id, PunchItem.pin_id.is_(None))
        .values(pin_id=pin.id, version=PunchItem.version + 1, updated_at=utcnow())
    )
    if not changed.rowcount:
        db.rollback()
        raise ApiError(409, "pin_exists", "This item already has a pin.")
    item.pin = pin
    activity.log(
        db,
        project_id=ctx.project.id,
        item_id=item.id,
        action=Action.edited,
        actor=ctx.member,
        details={
            "operation": "pin_linked",
            "pin_id": pin.id,
            "drawing_id": drawing.id,
            "page_number": body.page_number,
            "x": body.x,
            "y": body.y,
        },
    )
    ctx.project.updated_at = utcnow()
    db.commit()
    return pin_out(item, pin)


@router.delete("/pins/{pin_id}", status_code=204)
def remove_pin(pin_id: uuid.UUID, user: CurrentUser, db: DB):
    item = db.scalar(select(PunchItem).where(PunchItem.pin_id == pin_id).with_for_update(of=PunchItem))
    if not item:
        raise not_found("pin")
    ctx, item = item_context(db, user, item.id)
    ctx.require(Perm.item_create)
    ctx.require_writable()
    pin = item.pin
    if pin.drawing.is_archived or item.is_voided:
        raise ApiError(409, "drawing_archived", "The pin is read-only.")
    activity.log(
        db,
        project_id=item.project_id,
        item_id=item.id,
        action=Action.edited,
        actor=ctx.member,
        details={
            "operation": "pin_removed",
            "pin_id": pin.id,
            "drawing_id": pin.drawing_id,
            "page_number": pin.page_number,
            "x": float(pin.x_position),
            "y": float(pin.y_position),
        },
    )
    item.pin = None
    item.version += 1
    item.updated_at = ctx.project.updated_at = utcnow()
    db.flush()
    db.delete(pin)
    db.commit()


@router.patch("/pins/{pin_id}", response_model=PinOut)
def move_pin(pin_id: uuid.UUID, body: PinMoveIn, user: CurrentUser, db: DB):
    """Power Collaborators and Admins drag pins; the move is logged (SRS 4.5.6)."""
    item = db.scalar(select(PunchItem).where(PunchItem.pin_id == pin_id))
    if not item:
        raise not_found("pin")
    ctx, item = item_context(db, user, item.id)
    ctx.require(Perm.item_create)
    ctx.require_writable()
    pin = item.pin
    if pin.drawing.is_archived or item.is_voided:
        raise ApiError(409, "drawing_archived", "The pin is read-only.")
    page = body.page_number or pin.page_number
    if page > pin.drawing.page_count:
        raise ApiError(422, "validation", f"Page must be between 1 and {pin.drawing.page_count}.")
    before = {"page_number": pin.page_number, "x": float(pin.x_position), "y": float(pin.y_position)}
    pin.page_number, pin.x_position, pin.y_position = page, body.x, body.y
    activity.log(
        db,
        project_id=item.project_id,
        item_id=item.id,
        action=Action.pin_moved,
        actor=ctx.member,
        details={"changes": activity.changes(before, {"page_number": page, "x": body.x, "y": body.y})},
    )
    item.version += 1
    item.updated_at = utcnow()
    ctx.project.updated_at = utcnow()
    db.commit()
    return pin_out(item, pin)


# ----- Markups (Should) -------------------------------------------------------------------


def _markup_out(markup: Markup) -> MarkupOut:
    return MarkupOut(
        id=markup.id,
        drawing_id=markup.drawing_id,
        page_number=markup.page_number,
        punch_item_id=markup.punch_item_id,
        markup_type=markup.markup_type,
        geometry=markup.geometry,
        color=markup.color,
        stroke_width=markup.stroke_width,
        created_by=markup.created_by,
        created_at=markup.created_at,
    )


@router.get("/drawings/{drawing_id}/markups", response_model=list[MarkupOut])
def list_markups(drawing_id: uuid.UUID, user: CurrentUser, db: DB):
    _, drawing = drawing_context(db, user, drawing_id)
    rows = db.scalars(
        select(Markup).where(Markup.drawing_id == drawing.id, Markup.removed_at.is_(None)).order_by(Markup.created_at)
    )
    return [_markup_out(markup) for markup in rows]


@router.post("/drawings/{drawing_id}/markups", response_model=MarkupOut, status_code=201)
def create_markup(drawing_id: uuid.UUID, body: MarkupIn, user: CurrentUser, db: DB):
    ctx, drawing = drawing_context(db, user, drawing_id)
    ctx.require(Perm.markup_create)
    ctx.require_writable()
    if body.page_number > drawing.page_count:
        raise ApiError(422, "validation", f"Page must be between 1 and {drawing.page_count}.")
    if body.punch_item_id:
        item = db.get(PunchItem, body.punch_item_id)
        if not item or item.project_id != drawing.project_id:
            raise ApiError(422, "validation", "Link the markup to an item in this project.")
    markup = Markup(**body.model_dump(), drawing_id=drawing.id, created_by=ctx.member.id)
    db.add(markup)
    db.flush()
    activity.log(
        db,
        project_id=drawing.project_id,
        item_id=body.punch_item_id,
        action=Action.markup_added,
        actor=ctx.member,
        details={"markup_id": markup.id, "drawing_id": drawing.id, "type": body.markup_type},
    )
    db.commit()
    return _markup_out(markup)


def _owned_markup(db: Session, user, markup_id: uuid.UUID):
    markup = db.get(Markup, markup_id)
    if not markup or markup.removed_at:
        raise not_found("markup")
    ctx, _ = drawing_context(db, user, markup.drawing_id)
    if markup.created_by != ctx.member.id and ctx.role != RoleKey.admin:
        raise forbidden("Only the markup's creator or an Admin can change it.")
    ctx.require_writable()
    return ctx, markup


@router.patch("/markups/{markup_id}", response_model=MarkupOut)
def update_markup(markup_id: uuid.UUID, body: MarkupPatch, user: CurrentUser, db: DB):
    ctx, markup = _owned_markup(db, user, markup_id)
    data = body.model_dump(exclude_unset=True, exclude_none=True)
    merged = MarkupIn(
        page_number=markup.page_number,
        markup_type=markup.markup_type,
        geometry=data.get("geometry", markup.geometry),
        color=data.get("color", markup.color),
        stroke_width=data.get("stroke_width", markup.stroke_width),
    )
    markup.geometry, markup.color, markup.stroke_width = merged.geometry, merged.color, merged.stroke_width
    markup.updated_at = utcnow()
    activity.log(
        db,
        project_id=ctx.project.id,
        item_id=markup.punch_item_id,
        action=Action.markup_changed,
        actor=ctx.member,
        details={"markup_id": markup.id},
    )
    db.commit()
    return _markup_out(markup)


@router.delete("/markups/{markup_id}", status_code=204)
def delete_markup(markup_id: uuid.UUID, user: CurrentUser, db: DB):
    ctx, markup = _owned_markup(db, user, markup_id)
    markup.removed_at = utcnow()
    activity.log(
        db,
        project_id=ctx.project.id,
        item_id=markup.punch_item_id,
        action=Action.markup_removed,
        actor=ctx.member,
        details={"markup_id": markup.id},
    )
    db.commit()
