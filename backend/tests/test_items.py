"""Punch item rules: SRS 4.5, 4.8, 4.9, 4.10, 4.11, 4.13 and BR-01..BR-12."""

import uuid
from datetime import timedelta

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError

from app.models import ActivityHistory, Notification, RoleKey
from app.services.dates import today


def item_url(item, suffix=""):
    return f"/api/punch-items/{item['id']}{suffix}"


def status(client, item, new, headers, **extra):
    return client.patch(
        item_url(item, "/status"), json={"version": item["version"], "status": new, **extra}, headers=headers
    )


def history_actions(client, item, headers):
    return [entry["action"] for entry in client.get(item_url(item, "/history"), headers=headers).json()]


def test_create_item_numbers_sequentially_and_never_reuses(client, world, create_item):
    p, d, h = world["project"], world["drawing"], world["h"]["admin"]
    first = create_item(p.id, d["id"], h)
    second = create_item(p.id, d["id"], h)
    assert (first["item_number"], second["item_number"]) == (1, 2)
    assert first["status"] == "open" and first["pin"]["color"] == "#DC2626"
    assert first["priority"] == "medium"  # default (SRS 4.5.2)
    client.post(item_url(second, "/void"), json={"reason": "Duplicate"}, headers=h)
    assert create_item(p.id, d["id"], h)["item_number"] == 3  # BR-12


@pytest.mark.parametrize(
    "body, field",
    [
        ({"category": "plumbing"}, "title"),
        ({"title": "   ", "category": "plumbing"}, "title"),
        ({"title": "No category"}, "category"),
        ({"title": "x" * 101, "category": "plumbing"}, "title"),
        ({"title": "Bad category", "category": "vibes"}, "category"),
    ],
)
def test_required_fields(client, world, body, field):
    body = {**body, "pin": {"drawing_id": world["drawing"]["id"], "x": 0.5, "y": 0.5}}
    response = client.post(f"/api/projects/{world['project'].id}/punch-items", json=body, headers=world["h"]["admin"])
    assert response.status_code == 422
    assert any(field in error["loc"] for error in response.json()["detail"]["errors"])


@pytest.mark.parametrize("pin", [{}, {"pin": None}])
def test_create_without_a_pin_is_rejected(client, world, pin):
    """BR-01 / BR-02: every item is created with its one pin."""
    url = f"/api/projects/{world['project'].id}/punch-items"
    response = client.post(url, json={"title": "t", "category": "other", **pin}, headers=world["h"]["admin"])
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert detail["code"] == "validation"
    assert any(error["loc"] == ["body", "pin"] for error in detail["errors"])
    listed = client.get(url, headers=world["h"]["admin"]).json()
    assert listed["total"] == 0


def test_pin_location_is_bounded(client, world):
    url = f"/api/projects/{world['project'].id}/punch-items"
    h = world["h"]["admin"]
    out_of_page = {"title": "t", "category": "other", "pin": {"drawing_id": world["drawing"]["id"], "x": 1.2, "y": 0}}
    assert client.post(url, json=out_of_page, headers=h).status_code == 422
    bad_page = {
        "title": "t",
        "category": "other",
        "pin": {"drawing_id": world["drawing"]["id"], "page_number": 2, "x": 0.1, "y": 0.1},
    }
    assert client.post(url, json=bad_page, headers=h).status_code == 422


def test_due_date_cannot_be_in_the_past(client, world, create_item):
    url = f"/api/projects/{world['project'].id}/punch-items"
    yesterday = (today() - timedelta(days=1)).isoformat()
    body = {
        "title": "t",
        "category": "other",
        "due_date": yesterday,
        "pin": {"drawing_id": world["drawing"]["id"], "x": 0.1, "y": 0.1},
    }
    response = client.post(url, json=body, headers=world["h"]["admin"])
    assert response.status_code == 422 and response.json()["detail"]["code"] == "due_date_past"
    item = create_item(world["project"].id, world["drawing"]["id"], world["h"]["admin"], due_date=today().isoformat())
    assert item["due_date"] == today().isoformat()


def test_assignee_must_be_project_member(client, world, create_item):
    response = client.post(
        f"/api/projects/{world['project'].id}/punch-items",
        json={
            "title": "t",
            "category": "other",
            "assignee_id": str(world["users"]["other"].id),
            "pin": {"drawing_id": world["drawing"]["id"], "x": 0.1, "y": 0.1},
        },
        headers=world["h"]["admin"],
    )
    assert response.status_code == 422 and response.json()["detail"]["code"] == "assignee_not_member"


def review(client, item, headers, **extra):
    """Open -> In progress -> Ready for review, as the given user."""
    started = status(client, item, "in_progress", headers)
    assert started.status_code == 200, started.json()
    submitted = status(client, started.json(), "ready_for_review", headers, **extra)
    assert submitted.status_code == 200, submitted.json()
    return submitted.json()


def test_submit_for_review_then_admin_approves(client, world, create_item):
    """SCRUM-89 scenarios 1, 2 and 7."""
    admin, collab = world["h"]["admin"], world["h"]["collab"]
    collab_id = str(world["users"]["collab"].id)
    item = create_item(world["project"].id, world["drawing"]["id"], admin, assignee_id=collab_id)
    started = status(client, item, "in_progress", collab).json()
    assert started["pin"]["color"] == "#EAB308"
    back = status(client, started, "open", collab)  # in progress -> open is not a valid move
    assert back.status_code == 422 and back.json()["detail"]["code"] == "invalid_transition"
    submitted = status(client, started, "ready_for_review", collab, note="Replaced trap").json()
    assert submitted["status"] == "ready_for_review" and submitted["submitted_at"]
    assert submitted["pin"]["color"] == "#2563EB" and submitted["completed_at"] is None
    comments = client.get(item_url(item, "/comments"), headers=admin).json()
    assert comments[-1]["body"] == "Completion note: Replaced trap"
    listed = client.get(f"/api/projects/{world['project'].id}/punch-items", headers=admin).json()["items"]
    assert [i["status"] for i in listed] == ["ready_for_review"]

    closed = status(client, submitted, "closed", admin).json()
    assert closed["status"] == "closed" and closed["completed_at"] and closed["pin"]["color"] == "#6B7280"
    assert closed["closed_by"]["id"] == str(world["users"]["admin"].id)
    assert closed["assignee_id"] == collab_id  # stays visible and assigned


def test_open_item_can_be_submitted_directly(client, world, create_item):
    h = world["h"]["power"]
    item = create_item(world["project"].id, world["drawing"]["id"], h)
    assert status(client, item, "ready_for_review", h).json()["status"] == "ready_for_review"


def test_admin_rejects_with_a_reason(client, world, create_item):
    """SCRUM-89 scenarios 3 and 4."""
    admin = world["h"]["admin"]
    collab_id = str(world["users"]["collab"].id)
    item = create_item(world["project"].id, world["drawing"]["id"], admin, assignee_id=collab_id)
    submitted = review(client, item, world["h"]["collab"])
    missing = status(client, submitted, "in_progress", admin, reason="  ")
    assert missing.status_code == 422 and missing.json()["detail"]["code"] == "reason_required"
    assert client.get(item_url(item), headers=admin).json()["status"] == "ready_for_review"
    rejected = status(client, submitted, "in_progress", admin, reason="Trap still drips").json()
    assert rejected["status"] == "in_progress" and rejected["submitted_at"] is None
    assert rejected["assignee_id"] == collab_id
    comments = client.get(item_url(item, "/comments"), headers=admin).json()
    assert comments[-1]["body"] == "Rejected: Trap still drips"


@pytest.mark.parametrize("start", ["open", "in_progress"])
def test_an_item_cannot_skip_review(client, world, create_item, start):
    """SCRUM-89 scenarios 5 and 6: only a Ready for review item can be closed."""
    h = world["h"]["admin"]
    item = create_item(world["project"].id, world["drawing"]["id"], h)
    if start == "in_progress":
        item = status(client, item, "in_progress", h).json()
    response = status(client, item, "closed", h)
    assert response.status_code == 422 and response.json()["detail"]["code"] == "invalid_transition"
    assert client.get(item_url(item), headers=h).json()["status"] == start


@pytest.mark.parametrize("role", ["power", "collab"])
def test_only_admins_approve_or_reject(client, world, create_item, role):
    """SCRUM-95 scenarios 2 and 3, even on the Collaborator's own item."""
    admin = world["h"]["admin"]
    collab_id = str(world["users"]["collab"].id)
    item = create_item(world["project"].id, world["drawing"]["id"], admin, assignee_id=collab_id)
    submitted = review(client, item, world["h"]["collab"])
    for new, extra in (("closed", {}), ("in_progress", {"reason": "no"})):
        response = status(client, submitted, new, world["h"][role], **extra)
        assert response.status_code == 403, (new, response.json())
    assert client.get(item_url(item), headers=admin).json()["status"] == "ready_for_review"


def test_permissions_come_from_the_role_on_that_project(client, world, create_item, make_project):
    """SCRUM-95 scenario 4: an Admin elsewhere is only a Collaborator here."""
    collab_user = world["users"]["collab"]
    make_project({collab_user: RoleKey.admin}, name="Collab runs this one")
    admin = world["h"]["admin"]
    item = create_item(world["project"].id, world["drawing"]["id"], admin, assignee_id=str(collab_user.id))
    submitted = review(client, item, world["h"]["collab"])
    assert status(client, submitted, "closed", world["h"]["collab"]).status_code == 403


def test_who_can_submit_for_review(client, world, create_item):
    """SCRUM-95 scenario 5."""
    admin = world["h"]["admin"]
    collab_id = str(world["users"]["collab"].id)
    for role in ("admin", "power"):
        item = create_item(world["project"].id, world["drawing"]["id"], admin, assignee_id=collab_id)
        assert review(client, item, world["h"][role])["status"] == "ready_for_review"
    not_mine = create_item(
        world["project"].id, world["drawing"]["id"], admin, assignee_id=str(world["users"]["power"].id)
    )
    started = status(client, not_mine, "in_progress", admin).json()
    # A Collaborator who is not the assignee can't even see the item (BR-05 visibility).
    assert status(client, started, "ready_for_review", world["h"]["collab"]).status_code == 404


def test_closed_items_lock_for_everyone_but_an_admin_reopen(client, world, create_item):
    """SCRUM-89 scenario 8 and SCRUM-95 scenario 6."""
    admin, collab = world["h"]["admin"], world["h"]["collab"]
    collab_id = str(world["users"]["collab"].id)
    item = create_item(world["project"].id, world["drawing"]["id"], admin, assignee_id=collab_id)
    closed = status(client, review(client, item, collab), "closed", admin).json()
    for role in ("collab", "power"):
        for new in ("open", "in_progress", "ready_for_review"):
            response = status(client, closed, new, world["h"][role], reason="x")
            assert response.status_code == 403, (role, new)
    missing = status(client, closed, "open", admin)
    assert missing.status_code == 422 and missing.json()["detail"]["code"] == "reason_required"
    reopened = status(client, closed, "open", admin, reason="Still leaking").json()
    assert reopened["status"] == "open" and reopened["completed_at"] is None and reopened["closed_by"] is None
    assert reopened["pin"]["color"] == "#DC2626"
    comments = client.get(item_url(item, "/comments"), headers=admin).json()
    assert comments[-1]["body"] == "Reopened: Still leaking"
    assert history_actions(client, item, admin)[0] == "Reopened"


def test_stale_approve_is_not_saved_over_a_newer_change(client, world, create_item):
    """SCRUM-89 scenario 9."""
    admin = world["h"]["admin"]
    item = create_item(world["project"].id, world["drawing"]["id"], admin)
    submitted = review(client, item, admin)
    rejected = status(client, submitted, "in_progress", admin, reason="Redo").json()
    stale = status(client, submitted, "closed", admin)
    assert stale.status_code == 409 and stale.json()["detail"]["code"] == "version_conflict"
    assert client.get(item_url(item), headers=admin).json()["status"] == rejected["status"] == "in_progress"


def test_review_actions_need_membership_and_login(client, world, create_item):
    """SCRUM-95 scenarios 7 and 8."""
    admin = world["h"]["admin"]
    item = create_item(world["project"].id, world["drawing"]["id"], admin)
    submitted = review(client, item, admin)
    assert status(client, submitted, "closed", world["h"]["other"]).status_code in (403, 404)
    assert status(client, submitted, "closed", {}).status_code == 401
    assert client.get(item_url(item), headers=admin).json()["status"] == "ready_for_review"


def test_collaborator_updates_only_items_assigned_to_them(client, world, create_item):
    admin = world["h"]["admin"]
    collab_id = str(world["users"]["collab"].id)
    mine = create_item(world["project"].id, world["drawing"]["id"], admin, assignee_id=collab_id)
    other = create_item(world["project"].id, world["drawing"]["id"], admin)
    assert status(client, mine, "in_progress", world["h"]["collab"]).status_code == 200
    assert status(client, other, "in_progress", world["h"]["collab"]).status_code == 404
    done = status(client, {**mine, "version": mine["version"] + 1}, "ready_for_review", world["h"]["collab"])
    assert done.json()["status"] == "ready_for_review"


def test_optimistic_locking_rejects_stale_saves(client, world, create_item):
    h = world["h"]["admin"]
    item = create_item(world["project"].id, world["drawing"]["id"], h)
    first = client.patch(item_url(item), json={"version": item["version"], "title": "First edit"}, headers=h)
    assert first.status_code == 200 and first.json()["version"] == item["version"] + 1
    stale = client.patch(item_url(item), json={"version": item["version"], "title": "Second edit"}, headers=h)
    assert stale.status_code == 409 and stale.json()["detail"]["code"] == "version_conflict"
    assert client.get(item_url(item), headers=h).json()["title"] == "First edit"


def test_every_change_is_recorded_with_old_and_new_values(client, world, create_item, db):
    """SRS 4.13.1 / 8.3.1: creation, edit, assignment, status, comment, media, pin move, void."""
    h = world["h"]["admin"]
    item = create_item(world["project"].id, world["drawing"]["id"], h)
    item = client.patch(
        item_url(item), json={"version": item["version"], "title": "Renamed", "priority": "high"}, headers=h
    ).json()
    item = client.patch(
        item_url(item), json={"version": item["version"], "assignee_id": str(world["users"]["power"].id)}, headers=h
    ).json()
    item = status(client, item, "in_progress", h).json()
    client.post(item_url(item, "/comments"), json={"body": "On it"}, headers=h)
    client.patch(f"/api/pins/{item['pin']['id']}", json={"x": 0.9, "y": 0.9}, headers=h)
    client.post(item_url(item, "/void"), json={"reason": "Duplicate of #1"}, headers=h)
    entries = client.get(item_url(item, "/history"), headers=h).json()
    assert [e["action"] for e in entries] == [
        "Voided",
        "PinMoved",
        "Commented",
        "StatusChanged",
        "Assigned",
        "Edited",
        "Created",
    ]
    edited = next(e for e in entries if e["action"] == "Edited")
    assert edited["details"]["changes"] == {"title": ["Leaking sink trap", "Renamed"], "priority": ["medium", "high"]}
    assert all(e["actor"]["name"] == "Ada Admin" for e in entries)
    # Append-only (BR-08): the ORM refuses to change history.
    entry = db.scalar(select(ActivityHistory).limit(1))
    entry.action = "Edited"
    with pytest.raises(RuntimeError, match="append-only"):
        db.flush()
    db.rollback()


def test_database_refuses_history_changes_even_with_raw_sql(world, create_item, db):
    create_item(world["project"].id, world["drawing"]["id"], world["h"]["admin"])
    assert db.scalar(select(func.count()).select_from(ActivityHistory)) > 0
    statements = ["UPDATE activity_history SET action = 'Edited'", "DELETE FROM activity_history"]
    if db.get_bind().dialect.name == "postgresql":  # SQLite has no TRUNCATE
        statements.append("TRUNCATE activity_history")
    for statement in statements:
        with pytest.raises(DBAPIError, match="append-only"):
            db.execute(text(statement))
        db.rollback()


def test_void_hides_from_default_views_but_keeps_in_history(client, world, create_item):
    h = world["h"]["admin"]
    item = create_item(world["project"].id, world["drawing"]["id"], h)
    client.post(item_url(item, "/void"), json={"reason": "Wrong drawing"}, headers=h)
    listed = client.get(f"/api/projects/{world['project'].id}/punch-items", headers=h).json()
    assert listed["total"] == 0
    with_voided = client.get(f"/api/projects/{world['project'].id}/punch-items?include_voided=true", headers=h).json()
    assert with_voided["items"][0]["is_voided"] is True
    assert client.get(item_url(item), headers=h).json()["void_reason"] == "Wrong drawing"


def test_overdue_flag_counts_and_my_items_order(client, world, create_item, db):
    from app.models import PunchItem

    h = world["h"]["admin"]
    collab = str(world["users"]["collab"].id)
    later = create_item(
        world["project"].id,
        world["drawing"]["id"],
        h,
        title="Due later",
        assignee_id=collab,
        due_date=(today() + timedelta(days=5)).isoformat(),
    )
    late = create_item(world["project"].id, world["drawing"]["id"], h, title="Late", assignee_id=collab)
    record = db.get(PunchItem, uuid.UUID(late["id"]))
    record.due_date = today() - timedelta(days=2)  # set directly; the API refuses past dates
    db.commit()
    assert client.get(item_url(late), headers=h).json()["is_overdue"] is True
    summary = client.get("/api/projects", headers=h).json()[0]["counts"]
    assert summary == {
        "open": 2,
        "in_progress": 0,
        "ready_for_review": 0,
        "closed": 0,
        "overdue": 1,
        "total": 2,
    }
    mine = client.get("/api/me/punch-items?status=open,in_progress", headers=world["h"]["collab"]).json()
    assert [i["title"] for i in mine] == ["Late", "Due later"]  # overdue first (SRS 4.11.4)
    assert later["is_overdue"] is False


def test_filters_search_and_sort(client, world, create_item):
    p, d, h = world["project"], world["drawing"], world["h"]["admin"]
    create_item(p.id, d["id"], h, title="Cracked tile", category="finishes", priority="low", location="ENG 104")
    create_item(p.id, d["id"], h, title="Exit sign dark", category="electrical", priority="critical")
    create_item(
        p.id,
        d["id"],
        h,
        title="Slow drain",
        category="plumbing",
        priority="high",
        assignee_id=str(world["users"]["collab"].id),
        description="Hand sink near ENG 104",
    )
    base = f"/api/projects/{p.id}/punch-items"

    def titles(query):
        return [i["title"] for i in client.get(f"{base}?{query}", headers=h).json()["items"]]

    assert titles("category=electrical,plumbing") == ["Exit sign dark", "Slow drain"]
    assert titles(f"assignee_id={world['users']['collab'].id}") == ["Slow drain"]
    assert titles("unassigned=true") == ["Cracked tile", "Exit sign dark"]
    assert titles("q=eng%20104") == ["Cracked tile", "Slow drain"]  # location and description
    assert titles("q=%232") == ["Exit sign dark"]  # item number
    assert titles("sort=-priority") == ["Exit sign dark", "Slow drain", "Cracked tile"]
    assert titles("priority=low&status=open") == ["Cracked tile"]
    assert client.get(f"{base}?sort=bogus", headers=h).status_code == 422


def test_comments_mentions_and_edit_window(client, world, create_item, db):
    from app.models import Comment, utcnow

    h = world["h"]["admin"]
    item = create_item(world["project"].id, world["drawing"]["id"], h, assignee_id=str(world["users"]["collab"].id))
    comment = client.post(
        item_url(item, "/comments"),
        json={"body": "Please check @Pat", "mention_user_ids": [str(world["users"]["power"].id)]},
        headers=h,
    ).json()
    assert comment["author"]["name"] == "Ada Admin" and comment["is_edited"] is False
    power_notes = client.get("/api/notifications", headers=world["h"]["power"]).json()["items"]
    assert power_notes[0]["type"] == "mentioned"
    collab_types = [n["type"] for n in client.get("/api/notifications", headers=world["h"]["collab"]).json()["items"]]
    assert collab_types[:2] == ["commented", "assigned"]
    too_long = client.post(item_url(item, "/comments"), json={"body": "x" * 1001}, headers=h)
    assert too_long.status_code == 422
    outsider = client.post(
        item_url(item, "/comments"),
        json={"body": "hi", "mention_user_ids": [str(world["users"]["other"].id)]},
        headers=h,
    )
    assert outsider.status_code == 422
    edited = client.patch(f"/api/comments/{comment['id']}", json={"body": "Please check, Pat"}, headers=h)
    assert edited.json()["is_edited"] is True
    assert (
        client.patch(f"/api/comments/{comment['id']}", json={"body": "x"}, headers=world["h"]["power"]).status_code
        == 403
    )
    record = db.get(Comment, uuid.UUID(comment["id"]))
    record.created_at = utcnow() - timedelta(minutes=16)
    db.commit()
    late = client.patch(f"/api/comments/{comment['id']}", json={"body": "late"}, headers=h)
    assert late.status_code == 409 and late.json()["detail"]["code"] == "edit_window_closed"


def test_notifications_for_assignment_reassignment_and_status(client, world, create_item, db):
    h = world["h"]["admin"]
    collab, power = world["users"]["collab"], world["users"]["power"]
    item = create_item(world["project"].id, world["drawing"]["id"], h, assignee_id=str(collab.id))
    item = client.patch(
        item_url(item), json={"version": item["version"], "assignee_id": str(power.id)}, headers=h
    ).json()
    assert [
        n.type.value
        for n in db.scalars(
            select(Notification).where(Notification.recipient_id == collab.id).order_by(Notification.created_at)
        )
    ] == ["assigned", "reassigned"]
    status(client, item, "in_progress", world["h"]["power"])
    admin_notes = client.get("/api/notifications", headers=h).json()
    assert admin_notes["items"][0]["type"] == "status_changed" and admin_notes["unread_count"] == 1
    assert "#1" in admin_notes["items"][0]["message"]
    # The actor is never notified about their own change.
    assert all(
        n["type"] != "status_changed"
        for n in client.get("/api/notifications", headers=world["h"]["power"]).json()["items"]
    )
    first = admin_notes["items"][0]["id"]
    assert client.patch(f"/api/notifications/{first}", json={"is_read": True}, headers=h).status_code == 204
    assert client.get("/api/notifications", headers=h).json()["unread_count"] == 0
    client.post("/api/notifications/read-all", headers=world["h"]["collab"])
    assert client.get("/api/notifications", headers=world["h"]["collab"]).json()["unread_count"] == 0


def test_archived_project_is_read_only(client, world, create_item):
    h = world["h"]["admin"]
    item = create_item(world["project"].id, world["drawing"]["id"], h)
    client.patch(f"/api/projects/{world['project'].id}", json={"is_archived": True}, headers=h)
    blocked = client.post(item_url(item, "/comments"), json={"body": "x"}, headers=h)
    assert blocked.status_code == 409 and blocked.json()["detail"]["code"] == "project_archived"
    assert client.get(item_url(item), headers=h).status_code == 200  # still readable
    assert (
        client.patch(f"/api/projects/{world['project'].id}", json={"is_archived": False}, headers=h).status_code == 200
    )


def test_closed_item_must_be_reopened_before_any_edit(client, world, create_item):
    """SCRUM-100 scenario 7: no detail edits or reassignment while Closed."""
    h = world["h"]["admin"]
    item = create_item(world["project"].id, world["drawing"]["id"], h)
    closed = status(client, review(client, item, h), "closed", h).json()
    for change in ({"title": "New title"}, {"assignee_id": str(world["users"]["collab"].id)}):
        response = client.patch(item_url(item), json={"version": closed["version"], **change}, headers=h)
        assert response.status_code == 409 and response.json()["detail"]["code"] == "item_closed"
    assert client.get(item_url(item), headers=h).json()["title"] == closed["title"]


def test_viewer_creates_item_and_pin_in_one_request(client, world, upload_drawing, db):
    """SRS 4.5.1-4.5.3 / UC2: the drawing viewer's single POST creates the item and its pin together."""
    url = f"/api/projects/{world['project'].id}/punch-items"
    power, collab = world["h"]["power"], world["users"]["collab"]
    drawing = upload_drawing(world["project"].id, world["h"]["admin"], pages=2, name="A-102")
    pin = {"drawing_id": drawing["id"], "page_number": 2, "x": 0.75, "y": 0.125}
    body = {
        "title": "Missing outlet cover",
        "category": "electrical",
        "description": "Cover plate missing.",
        "location": "Room 214",
        "priority": "high",
        "due_date": (today() + timedelta(days=3)).isoformat(),
        "assignee_id": str(collab.id),
        "pin": pin,
    }
    # A page outside the drawing is rejected before an item number is used (BR-12).
    bad_page = client.post(url, json={**body, "pin": {**pin, "page_number": 3}}, headers=power)
    assert bad_page.status_code == 422
    assert client.post(url, json=body, headers=world["h"]["collab"]).status_code == 403  # UC2 alt 1a

    item = client.post(url, json=body, headers=power).json()
    assert item["item_number"] == 1 and item["status"] == "open"
    assert item["pin"]["color"] == "#DC2626"
    assert {k: item["pin"][k] for k in ("drawing_id", "page_number", "x", "y")} == pin
    assert item["drawing"]["id"] == drawing["id"]
    viewer_pins = client.get(f"/api/drawings/{drawing['id']}", headers=power).json()["pins"]
    assert [(p["punch_item_id"], p["item_number"]) for p in viewer_pins] == [(item["id"], 1)]

    created = client.get(item_url(item, "/history"), headers=power).json()[-1]
    assert created["action"] == "Created"
    assert created["details"]["values"]["pin"] == pin
    notes = db.scalars(select(Notification).where(Notification.recipient_id == collab.id)).all()
    assert [n.type.value for n in notes] == ["assigned"]
