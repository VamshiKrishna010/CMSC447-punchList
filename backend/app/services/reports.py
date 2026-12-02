"""Report and export builders (SRS 4.14, Section 9). Every file shows when and by whom it
was generated (BR-13). PDFs are standard ISO 32000 files built with pypdf and ReportLab."""

import csv
import io
import logging
import math
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime

from pypdf import PdfReader, PdfWriter
from pypdf.annotations import Text as TextAnnotation
from pypdf.generic import ArrayObject, FloatObject, NameObject, NumberObject
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.pdfgen import canvas as rl_canvas
from reportlab.platypus import Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import (
    ACTIVE_STATUSES,
    STATUS_COLOR,
    Comment,
    Drawing,
    ItemStatus,
    Markup,
    Media,
    MediaType,
    Project,
    PunchItem,
    User,
)
from ..storage import get_storage
from .dates import local_date, today

STATUS_LABEL = {
    ItemStatus.open: "Open",
    ItemStatus.in_progress: "In progress",
    ItemStatus.ready_for_review: "Ready for review",
    ItemStatus.closed: "Closed",
}
CATEGORY_LABEL = {
    "architectural": "Architectural",
    "structural": "Structural",
    "mechanical_hvac": "Mechanical/HVAC",
    "electrical": "Electrical",
    "plumbing": "Plumbing",
    "fire_protection": "Fire Protection",
    "finishes": "Finishes",
    "furniture_equipment": "Furniture/Equipment",
    "site": "Site",
    "other": "Other",
}
GOLD = colors.HexColor("#FDB515")
logger = logging.getLogger("punchlist.reports")


@dataclass
class Stamp:
    project: Project
    user: User
    at: datetime

    @property
    def text(self) -> str:
        local = self.at.astimezone(get_settings().tz)
        return f"Generated {local:%Y-%m-%d %H:%M %Z} by {self.user.full_name}"


def status_text(item: PunchItem) -> str:
    return "Voided" if item.is_voided else STATUS_LABEL[item.status]


def assignee_name(item: PunchItem) -> str:
    return item.assignee.user.full_name if item.assignee else "Unassigned"


def assignee_company(item: PunchItem) -> str:
    return item.assignee.user.company.name if item.assignee else ""


def _overdue_days(item: PunchItem) -> int:
    if item.is_voided or item.status not in ACTIVE_STATUSES or not item.due_date:
        return 0
    return max(0, (today() - item.due_date).days)


# ----- CSV --------------------------------------------------------------------------------


def _csv(rows: list[list], stamp: Stamp, title: str) -> bytes:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow([f"{title} - {stamp.project.name}"])
    writer.writerow([stamp.text])
    writer.writerow([])
    writer.writerows(rows)
    return ("﻿" + buffer.getvalue()).encode("utf-8")  # BOM so Excel reads UTF-8


ITEM_HEADER = [
    "Number",
    "Title",
    "Drawing",
    "Location",
    "Category",
    "Priority",
    "Status",
    "Assignee",
    "Due date",
    "Closed date",
]


def _item_row(item: PunchItem) -> list:
    return [
        item.item_number,
        item.title,
        item.pin.drawing.drawing_name if item.pin else "Unpinned",
        item.location or "",
        CATEGORY_LABEL[item.category.value],
        item.priority.value.capitalize(),
        status_text(item),
        assignee_name(item),
        item.due_date.isoformat() if item.due_date else "",
        local_date(item.completed_at).isoformat() if item.completed_at else "",
    ]


def summary_stats(items: list[PunchItem]) -> dict:
    active = [item for item in items if not item.is_voided]
    by_status = {label: 0 for label in STATUS_LABEL.values()}
    by_category: dict[str, int] = defaultdict(int)
    durations = []
    for item in active:
        by_status[STATUS_LABEL[item.status]] += 1
        by_category[CATEGORY_LABEL[item.category.value]] += 1
        if item.completed_at:
            durations.append((item.completed_at - item.created_at).total_seconds() / 86400)
    total = len(active)
    return {
        "total": total,
        "by_status": by_status,
        "by_category": dict(sorted(by_category.items())),
        "percent_completed": round(100 * by_status["Closed"] / total, 1) if total else 0.0,
        "overdue": sum(1 for item in active if _overdue_days(item) > 0),
        "avg_days_to_complete": round(sum(durations) / len(durations), 1) if durations else None,
        "voided": len(items) - total,
    }


def summary_csv(items: list[PunchItem], stamp: Stamp) -> bytes:
    stats = summary_stats(items)
    rows: list[list] = [
        ["Status", "Count"],
        *[[k, v] for k, v in stats["by_status"].items()],
        [],
        ["Category", "Count"],
        *[[k, v] for k, v in stats["by_category"].items()],
        [],
        ["Percent closed", stats["percent_completed"]],
        ["Overdue", stats["overdue"]],
        ["Average days to complete", stats["avg_days_to_complete"] or ""],
        [],
        ITEM_HEADER,
    ]
    rows += [_item_row(item) for item in sorted(items, key=lambda i: i.item_number)]
    return _csv(rows, stamp, "Punch List Summary Report")


def assignee_groups(items: list[PunchItem]) -> list[dict]:
    groups: dict[tuple, dict] = {}
    for item in items:
        if item.is_voided:
            continue
        key = (assignee_name(item), assignee_company(item))
        group = groups.setdefault(
            key, {"assignee": key[0], "company": key[1], "open": 0, "in_progress": 0, "overdue": 0, "overdue_items": []}
        )
        if item.status == ItemStatus.open:
            group["open"] += 1
        elif item.status == ItemStatus.in_progress:
            group["in_progress"] += 1
        days = _overdue_days(item)
        if days:
            group["overdue"] += 1
            group["overdue_items"].append((item, days))
    for group in groups.values():
        group["overdue_items"].sort(key=lambda pair: (-pair[1], pair[0].item_number))
    return sorted(groups.values(), key=lambda g: (-g["overdue"], g["company"], g["assignee"]))


def assignee_csv(items: list[PunchItem], stamp: Stamp) -> bytes:
    groups = assignee_groups(items)
    rows: list[list] = [["Assignee", "Company", "Open", "In progress", "Overdue"]]
    rows += [[g["assignee"], g["company"], g["open"], g["in_progress"], g["overdue"]] for g in groups]
    rows += [[], ["Assignee", "Company", "Number", "Title", "Due date", "Days overdue", "Status"]]
    for group in groups:
        for item, days in group["overdue_items"]:
            rows.append(
                [
                    group["assignee"],
                    group["company"],
                    item.item_number,
                    item.title,
                    item.due_date.isoformat(),
                    days,
                    status_text(item),
                ]
            )
    return _csv(rows, stamp, "Assignee / Overdue Report")


# ----- PDF reports ------------------------------------------------------------------------

styles = getSampleStyleSheet()
SMALL = ParagraphStyle("small", parent=styles["BodyText"], fontSize=8, leading=10)
CELL = ParagraphStyle("cell", parent=styles["BodyText"], fontSize=8, leading=10)


def _doc(buffer, stamp: Stamp, title: str) -> SimpleDocTemplate:
    def decorate(canvas, doc):
        canvas.saveState()
        canvas.setFillColor(colors.black)
        canvas.rect(0, letter[1] - 0.45 * inch, letter[0], 0.45 * inch, fill=1, stroke=0)
        canvas.setFillColor(GOLD)
        canvas.setFont("Helvetica-Bold", 10)
        canvas.drawString(0.6 * inch, letter[1] - 0.3 * inch, f"PunchList - {title}")
        canvas.setFillColor(colors.black)
        canvas.setFont("Helvetica", 7.5)
        canvas.drawString(0.6 * inch, 0.4 * inch, f"{stamp.project.name} - {stamp.text}")
        canvas.drawRightString(letter[0] - 0.6 * inch, 0.4 * inch, f"Page {doc.page}")
        canvas.restoreState()

    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        title=f"{title} - {stamp.project.name}",
        author=stamp.user.full_name,
        leftMargin=0.6 * inch,
        rightMargin=0.6 * inch,
        topMargin=0.75 * inch,
        bottomMargin=0.7 * inch,
    )
    doc.decorate = decorate
    return doc


def _table(rows: list[list], widths=None, header=True) -> Table:
    table = Table([[Paragraph(str(c), CELL) for c in row] for row in rows], colWidths=widths, repeatRows=1)
    style = [("GRID", (0, 0), (-1, -1), 0.25, colors.grey), ("VALIGN", (0, 0), (-1, -1), "TOP")]
    if header:
        style += [("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#EEEEEE"))]
    table.setStyle(TableStyle(style))
    return table


def _build(doc: SimpleDocTemplate, story: list) -> None:
    doc.build(story, onFirstPage=doc.decorate, onLaterPages=doc.decorate)


def summary_pdf(items: list[PunchItem], stamp: Stamp) -> bytes:
    stats = summary_stats(items)
    buffer = io.BytesIO()
    doc = _doc(buffer, stamp, "Punch List Summary Report")
    story = [Paragraph(stamp.project.name, styles["Title"]), Paragraph(stamp.text, SMALL), Spacer(1, 10)]
    story.append(
        Paragraph(
            f"<b>{stats['total']}</b> items &middot; <b>{stats['percent_completed']}%</b> closed &middot; "
            f"<b>{stats['overdue']}</b> overdue &middot; average days to complete: "
            f"<b>{stats['avg_days_to_complete'] if stats['avg_days_to_complete'] is not None else 'n/a'}</b>",
            styles["BodyText"],
        )
    )
    story.append(Spacer(1, 8))
    status_rows = [["Status", "Count"], *[[k, v] for k, v in stats["by_status"].items()]]
    category_rows = [["Category", "Count"], *[[k, v] for k, v in stats["by_category"].items()]]
    story.append(
        Table(
            [[_table(status_rows, [1.6 * inch, 0.8 * inch]), _table(category_rows, [1.8 * inch, 0.8 * inch])]],
            hAlign="LEFT",
        )
    )
    story += [Spacer(1, 12), Paragraph("All items", styles["Heading2"])]
    rows = [ITEM_HEADER] + [_item_row(item) for item in sorted(items, key=lambda i: i.item_number)]
    widths = [0.5, 1.4, 0.9, 0.8, 0.8, 0.6, 0.7, 0.9, 0.7, 0.7]
    story.append(_table(rows, [w * inch for w in widths]))
    _build(doc, story)
    return buffer.getvalue()


def assignee_pdf(items: list[PunchItem], stamp: Stamp) -> bytes:
    groups = assignee_groups(items)
    buffer = io.BytesIO()
    doc = _doc(buffer, stamp, "Assignee / Overdue Report")
    story = [Paragraph(stamp.project.name, styles["Title"]), Paragraph(stamp.text, SMALL), Spacer(1, 10)]
    rows = [["Assignee", "Company", "Open", "In progress", "Overdue"]]
    rows += [[g["assignee"], g["company"], g["open"], g["in_progress"], g["overdue"]] for g in groups]
    story.append(_table(rows, [1.8 * inch, 1.9 * inch, 0.8 * inch, 1 * inch, 0.8 * inch]))
    for group in groups:
        if not group["overdue_items"]:
            continue
        story += [
            Spacer(1, 10),
            Paragraph(f"{group['assignee']} ({group['company'] or 'no company'})", styles["Heading3"]),
        ]
        detail = [["Number", "Title", "Due date", "Days overdue", "Status"]]
        detail += [
            [f"#{item.item_number}", item.title, item.due_date.isoformat(), days, status_text(item)]
            for item, days in group["overdue_items"]
        ]
        story.append(_table(detail, [0.7 * inch, 3 * inch, 1 * inch, 1 * inch, 0.9 * inch]))
    if not any(group["overdue_items"] for group in groups):
        story += [Spacer(1, 10), Paragraph("No items are overdue.", styles["BodyText"])]
    _build(doc, story)
    return buffer.getvalue()


# ----- Annotated drawing export (Report 1) ------------------------------------------------


def _draw_markup(c: rl_canvas.Canvas, markup: Markup, width: float, height: float) -> None:
    geometry = markup.geometry or {}
    c.setStrokeColor(colors.HexColor(markup.color))
    c.setFillColor(colors.HexColor(markup.color))
    c.setLineWidth(markup.stroke_width)

    def px(x, y):
        return x * width, height - y * height

    kind = markup.markup_type.value
    if kind == "freehand" and geometry.get("points"):
        points = [px(p["x"], p["y"]) for p in geometry["points"]]
        path = c.beginPath()
        path.moveTo(*points[0])
        for point in points[1:]:
            path.lineTo(*point)
        c.drawPath(path, stroke=1, fill=0)
    elif kind in ("line", "arrow") and {"x1", "y1", "x2", "y2"} <= geometry.keys():
        x1, y1 = px(geometry["x1"], geometry["y1"])
        x2, y2 = px(geometry["x2"], geometry["y2"])
        c.line(x1, y1, x2, y2)
        if kind == "arrow":
            angle = math.atan2(y2 - y1, x2 - x1)
            size = 6 + markup.stroke_width * 2
            for delta in (2.6, -2.6):
                c.line(x2, y2, x2 + size * math.cos(angle + delta), y2 + size * math.sin(angle + delta))
    elif kind in ("rectangle", "ellipse", "cloud") and {"x", "y", "w", "h"} <= geometry.keys():
        x, top = px(geometry["x"], geometry["y"])
        w, h = geometry["w"] * width, geometry["h"] * height
        if kind == "rectangle":
            c.rect(x, top - h, w, h, stroke=1, fill=0)
        else:
            if kind == "cloud":
                c.setDash(4, 2)
            c.ellipse(x, top - h, x + w, top, stroke=1, fill=0)
            c.setDash()
    elif kind == "text" and {"x", "y"} <= geometry.keys():
        x, y = px(geometry["x"], geometry["y"])
        c.setFont("Helvetica-Bold", float(geometry.get("size", 10)))
        c.drawString(x, y, str(geometry.get("text", ""))[:200])


def _overlay(width: float, height: float, pins: list[PunchItem], markups: list[Markup]) -> bytes:
    """One transparent page with numbered, status-colored pins and markups."""
    buffer = io.BytesIO()
    c = rl_canvas.Canvas(buffer, pagesize=(width, height))
    for markup in markups:
        _draw_markup(c, markup, width, height)
    radius = max(7.0, min(width, height) / 90)
    for item in pins:
        x, y = float(item.pin.x_position) * width, height - float(item.pin.y_position) * height
        c.setStrokeColor(colors.white)
        c.setLineWidth(1.5)
        c.setFillColor(colors.HexColor(STATUS_COLOR[item.status]))
        c.circle(x, y, radius, stroke=1, fill=1)
        c.setFillColor(colors.white)
        c.setFont("Helvetica-Bold", radius * 0.95)
        c.drawCentredString(x, y - radius * 0.33, str(item.item_number))
    c.save()
    return buffer.getvalue()


def _detail_pages(db: Session, items: list[PunchItem], stamp: Stamp, include_photos: bool) -> bytes:
    """Item detail blocks: number, title, status, category, priority, location, assignee, due date,
    description, photo thumbnails, and the three most recent comments (SRS 4.14.2)."""
    storage = get_storage()
    buffer = io.BytesIO()
    doc = _doc(buffer, stamp, "Annotated Drawing Export")
    story: list = [Paragraph("Punch item details", styles["Title"]), Paragraph(stamp.text, SMALL), Spacer(1, 6)]
    for item in items:
        block: list = [Paragraph(f"#{item.item_number} {item.title}", styles["Heading3"])]
        rows = [
            ["Status", status_text(item), "Category", CATEGORY_LABEL[item.category.value]],
            ["Priority", item.priority.value.capitalize(), "Location", item.location or ""],
            ["Assignee", assignee_name(item), "Due date", item.due_date.isoformat() if item.due_date else ""],
        ]
        block.append(_table(rows, [0.9 * inch, 2.4 * inch, 0.9 * inch, 2.4 * inch], header=False))
        if item.description:
            block += [Spacer(1, 4), Paragraph(item.description.replace("\n", "<br/>"), SMALL)]
        if include_photos:
            photos = db.scalars(
                select(Media)
                .where(
                    Media.punch_item_id == item.id,
                    Media.media_type == MediaType.image,
                    Media.removed_at.is_(None),
                    Media.content_type.in_(["image/jpeg", "image/png"]),
                )
                .order_by(Media.upload_date)
                .limit(4)
            ).all()
            cells = []
            for photo in photos:
                try:
                    image = Image(io.BytesIO(storage.read(photo.file_path)))
                    ratio = min(1.5 * inch / image.imageWidth, 1.2 * inch / image.imageHeight)
                    image.drawWidth, image.drawHeight = image.imageWidth * ratio, image.imageHeight * ratio
                    cells.append(image)
                except Exception as error:  # noqa: BLE001 - a broken photo must not fail the export
                    logger.warning("Skipped photo %s in export: %s", photo.id, error)
            if cells:
                block += [Spacer(1, 4), Table([cells], hAlign="LEFT")]
        comments = db.scalars(
            select(Comment).where(Comment.punch_item_id == item.id).order_by(Comment.created_at.desc()).limit(3)
        ).all()
        for comment in comments:
            when = comment.created_at.astimezone(get_settings().tz)
            block.append(
                Paragraph(
                    f"<b>{comment.author.user.full_name}</b> ({when:%Y-%m-%d %H:%M}): "
                    f"{comment.body.replace('<', '&lt;')}",
                    SMALL,
                )
            )
        block.append(Spacer(1, 10))
        story.append(KeepTogether(block))
    _build(doc, story)
    return buffer.getvalue()


def drawing_pdf(
    db: Session, drawing: Drawing, items: list[PunchItem], stamp: Stamp, include_markups: bool, include_photos: bool
) -> bytes:
    """Original sheets with each pin drawn and attached as a PDF text annotation (pop-up note)."""
    original = get_storage().read(drawing.file_path)
    reader = PdfReader(io.BytesIO(original), strict=False)
    writer = PdfWriter(clone_from=reader)
    writer.add_metadata(
        {
            "/Title": f"{drawing.drawing_name} - {stamp.project.name}",
            "/Author": stamp.user.full_name,
            "/Subject": stamp.text,
            "/Producer": "PunchList",
        }
    )
    markups = []
    if include_markups:
        markups = db.scalars(select(Markup).where(Markup.drawing_id == drawing.id, Markup.removed_at.is_(None))).all()
    for index, page in enumerate(writer.pages):
        number = index + 1
        box = page.mediabox
        width, height = float(box.width), float(box.height)
        page_items = [item for item in items if item.pin and item.pin.page_number == number]
        page_markups = [m for m in markups if m.page_number == number]
        if not page_items and not page_markups:
            continue
        overlay = PdfReader(io.BytesIO(_overlay(width, height, page_items, page_markups))).pages[0]
        page.merge_transformed_page(overlay, (1, 0, 0, 1, float(box.left), float(box.bottom)))
        for item in page_items:
            x = float(box.left) + float(item.pin.x_position) * width
            y = float(box.bottom) + height - float(item.pin.y_position) * height
            note = TextAnnotation(
                rect=(x - 8, y - 8, x + 8, y + 8),
                text=f"#{item.item_number} {item.title}\nStatus: {status_text(item)}\nAssignee: {assignee_name(item)}",
                open=False,
            )
            note[NameObject("/T")] = NameObject(f"/Item{item.item_number}")
            note[NameObject("/F")] = NumberObject(4)  # print flag
            r, g, b = (int(STATUS_COLOR[item.status][i : i + 2], 16) / 255 for i in (1, 3, 5))
            note[NameObject("/C")] = ArrayObject([FloatObject(r), FloatObject(g), FloatObject(b)])
            writer.add_annotation(page_number=index, annotation=note)
    details = PdfReader(
        io.BytesIO(_detail_pages(db, sorted(items, key=lambda i: i.item_number), stamp, include_photos))
    )
    for page in details.pages:
        writer.add_page(page)
    output = io.BytesIO()
    writer.write(output)
    return output.getvalue()
