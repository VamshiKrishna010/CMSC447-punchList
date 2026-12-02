"""SRS v1.0 Table 4.1 role permission matrix, enforced on every protected route (SRS 4.2.3).

Sprint 3 narrows two rows: only Admins approve (close) and reopen items (SCRUM-95), and a
Collaborator adds photos only to items assigned to them (SCRUM-113)."""

from enum import StrEnum

from .models import RoleKey


class Perm(StrEnum):
    project_manage = "project.manage"  # create/edit/archive projects; manage members and roles
    drawing_manage = "drawing.manage"  # upload, rename, replace, archive drawings
    project_view = "project.view"  # view projects, drawings, and all punch items
    item_create = "item.create"  # create items and pins; edit item details; move pins
    item_assign = "item.assign"  # assign/reassign; set due dates
    item_status_any = "item.status.any"  # change status of any item (else only assigned items)
    item_close = "item.close"  # approve or reject an item that is Ready for review
    item_reopen = "item.reopen"  # reopen a Closed item
    item_media_comment = "item.media_comment"  # add photos/videos and comments
    markup_create = "markup.create"
    item_void = "item.void"
    export_run = "export.run"  # export annotated PDFs and reports


A, P, C = RoleKey.admin, RoleKey.power_collaborator, RoleKey.collaborator

MATRIX: dict[Perm, frozenset[RoleKey]] = {
    Perm.project_manage: frozenset({A}),
    Perm.drawing_manage: frozenset({A}),
    Perm.project_view: frozenset({A, P, C}),
    Perm.item_create: frozenset({A, P}),
    Perm.item_assign: frozenset({A, P}),
    Perm.item_status_any: frozenset({A, P}),
    Perm.item_close: frozenset({A}),
    Perm.item_reopen: frozenset({A}),
    Perm.item_media_comment: frozenset({A, P, C}),
    Perm.markup_create: frozenset({A, P}),
    Perm.item_void: frozenset({A}),
    Perm.export_run: frozenset({A}),
}


def allows(role: RoleKey, perm: Perm) -> bool:
    return role in MATRIX[perm]
