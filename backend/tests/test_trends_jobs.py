"""Dashboard work history, scheduled reminders, email delivery, and the frontend contract."""

import uuid
from datetime import timedelta

from sqlalchemy import select

from app.models import Action, ActivityHistory, Notification, ProjectMember, PunchItem, utcnow
from app.services import email
from app.services.dates import today
from app.services.jobs import cleanup, send_due_reminders
from app.services.notify import deliver_pending_emails


def test_work_trends_replays_assignment_history(client, world, create_item, db):
    h = world["h"]["admin"]
    collab = world["users"]["collab"]
    member = db.scalar(select(ProjectMember).where(ProjectMember.user_id == world["users"]["admin"].id))
    project_id = world["project"].id
    # One item assigned five days ago and completed two days ago (history from before the review
    # workflow says "completed"); one assigned today.
    old = create_item(project_id, world["drawing"]["id"], h, title="Old")
    db.add_all(
        [
            ActivityHistory(
                project_id=project_id,
                punch_item_id=uuid.UUID(old["id"]),
                project_member_id=member.id,
                action=Action.assigned,
                timestamp=utcnow() - timedelta(days=5),
                details={"changes": {"assignee_id": [None, str(collab.id)]}},
            ),
            ActivityHistory(
                project_id=project_id,
                punch_item_id=uuid.UUID(old["id"]),
                project_member_id=member.id,
                action=Action.status_changed,
                timestamp=utcnow() - timedelta(days=2),
                details={"changes": {"status": ["open", "completed"]}},
            ),
        ]
    )
    record = db.get(PunchItem, uuid.UUID(old["id"]))
    record.status = "closed"
    db.commit()
    create_item(project_id, world["drawing"]["id"], h, title="New", assignee_id=str(collab.id))
    points = client.get("/api/me/work-trends?days=14", headers=world["h"]["collab"]).json()["points"]
    assert len(points) == 14 and points[-1]["date"] == today().isoformat()
    by_day = {p["date"]: p for p in points}
    day = lambda offset: (today() - timedelta(days=offset)).isoformat()  # noqa: E731
    assert by_day[day(5)]["added"] == 1 and by_day[day(5)]["pending"] == 1
    assert by_day[day(3)]["pending"] == 1 and by_day[day(2)]["pending"] == 0
    assert by_day[day(0)] == {"date": day(0), "added": 1, "pending": 1}
    assert client.get("/api/me/work-trends?days=0", headers=h).status_code == 422


def test_due_soon_and_overdue_reminders_are_sent_once(client, world, create_item, db):
    h = world["h"]["admin"]
    collab = str(world["users"]["collab"].id)
    soon = create_item(
        world["project"].id,
        world["drawing"]["id"],
        h,
        title="Soon",
        assignee_id=collab,
        due_date=(today() + timedelta(days=1)).isoformat(),
    )
    late = create_item(world["project"].id, world["drawing"]["id"], h, title="Late", assignee_id=collab)
    db.get(PunchItem, uuid.UUID(late["id"])).due_date = today() - timedelta(days=1)
    db.commit()
    assert send_due_reminders(db) == 2
    assert send_due_reminders(db) == 0  # SRS 8.5.3: only once
    types = {n["type"] for n in client.get("/api/notifications", headers=world["h"]["collab"]).json()["items"]}
    assert {"due_soon", "overdue"} <= types
    assert soon["due_date"]


def test_email_delivery_respects_preferences(client, world, create_item, db):
    collab_h = world["h"]["collab"]
    prefs = client.put("/api/me/notification-preferences", json={"email": {"assigned": False}}, headers=collab_h)
    assert prefs.json()["email"]["assigned"] is False and prefs.json()["email"]["commented"] is True
    email.outbox.clear()
    item = create_item(
        world["project"].id, world["drawing"]["id"], world["h"]["admin"], assignee_id=str(world["users"]["collab"].id)
    )
    client.post(
        f"/api/punch-items/{item['id']}/comments", json={"body": "Starting Monday"}, headers=world["h"]["admin"]
    )
    db.expire_all()  # the worker uses a fresh session; drop this test session's cached rows
    deliver_pending_emails(db)
    sent_to_collab = [m for m in email.outbox if m.to == world["users"]["collab"].email]
    assert len(sent_to_collab) == 1 and "commented" in sent_to_collab[0].subject
    assert f"/items/{item['id']}" in sent_to_collab[0].body  # link that opens the item (SRS 7.4.5)
    states = {n.type.value: n.email_state for n in db.scalars(select(Notification))}
    assert states["assigned"] == "skipped"
    # In-app notifications are always on.
    assert client.get("/api/notifications", headers=collab_h).json()["unread_count"] == 2


def test_old_notifications_are_cleaned_up(client, world, db):
    db.add(
        Notification(
            recipient_id=world["users"]["collab"].id,
            type="assigned",
            message="old",
            created_at=utcnow() - timedelta(days=91),
        )
    )
    db.commit()
    cleanup(db)
    assert db.scalar(select(Notification).where(Notification.message == "old")) is None


def test_frontend_contract_shapes(client, world, create_item):
    """Field-for-field match with the zod schemas in frontend/src (Section 11 of the spec)."""
    h = world["h"]["collab"]
    create_item(
        world["project"].id, world["drawing"]["id"], world["h"]["admin"], assignee_id=str(world["users"]["collab"].id)
    )
    project = client.get("/api/projects", headers=h).json()[0]
    assert set(project) == {
        "start_date",
        "end_date",
        "id",
        "name",
        "description",
        "location",
        "is_archived",
        "status",
        "my_role",
        "access",
        "counts",
        "thumbnail_url",
        "updated_at",
    }
    assert set(project["counts"]) == {"open", "in_progress", "ready_for_review", "closed", "overdue", "total"}
    assert project["updated_at"].endswith("Z")
    assigned = client.get("/api/me/punch-items?status=open,in_progress", headers=h).json()[0]
    assert set(assigned) == {
        "id",
        "assignee_id",
        "project_id",
        "project_name",
        "item_number",
        "title",
        "status",
        "priority",
        "category",
        "location",
        "due_date",
        "drawing",
    }
    assert set(assigned["drawing"]) == {"id", "name"}
    notes = client.get("/api/notifications?limit=20", headers=h).json()
    assert set(notes) == {"items", "unread_count"}
    assert set(notes["items"][0]) == {"id", "type", "is_read", "created_at", "message", "project_id", "punch_item_id"}
    assert notes["items"][0]["created_at"].endswith("Z")
    error = client.post("/api/auth/login", json={"email": "x@umbc.test", "password": "y"}).json()
    assert set(error["detail"]) >= {"code", "message"}
