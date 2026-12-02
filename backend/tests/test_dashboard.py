"""Dashboard summary, activity feed, cross-project item list, and their visibility rules."""

import uuid
from datetime import timedelta

import pytest
from sqlalchemy import select

from app.models import Action, ActivityHistory, ItemStatus, ProjectMember, PunchItem, utcnow
from app.services.dashboard import week_start
from app.services.dates import today

DAY = timedelta(days=1)


def set_item(db, item: dict, **fields) -> None:
    """Set columns the API refuses on purpose (past due dates, back-dated completion)."""
    record = db.get(PunchItem, uuid.UUID(item["id"]))
    for key, value in fields.items():
        setattr(record, key, value)
    db.commit()


def status(client, item_id: str, new: str, headers, **extra):
    current = client.get(f"/api/punch-items/{item_id}", headers=headers).json()
    response = client.patch(
        f"/api/punch-items/{item_id}/status",
        json={"version": current["version"], "status": new, **extra},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    return response.json()


def dashboard(client, headers) -> dict:
    response = client.get("/api/me/dashboard", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


@pytest.fixture
def scene(client, world, create_item, db):
    """Six items in the shared project, covering every dashboard bucket:
    a: assigned collab, overdue 3 days      b: assigned collab, due today
    c: assigned admin, overdue 1 day         d: unassigned, due tomorrow, in progress
    e: assigned admin, due in 2 days        f: assigned collab, closed (was due yesterday)
    plus one voided overdue item that must never be counted."""
    h = world["h"]["admin"]
    pid, did = world["project"].id, world["drawing"]["id"]
    collab, admin = str(world["users"]["collab"].id), str(world["users"]["admin"].id)
    t = today()
    items = {
        "a": create_item(pid, did, h, title="A overdue", assignee_id=collab),
        "b": create_item(pid, did, h, title="B due today", assignee_id=collab, due_date=t.isoformat()),
        "c": create_item(pid, did, h, title="C overdue", assignee_id=admin),
        "d": create_item(pid, did, h, title="D due tomorrow", due_date=(t + DAY).isoformat()),
        "e": create_item(pid, did, h, title="E later", assignee_id=admin, due_date=(t + 2 * DAY).isoformat()),
        "f": create_item(pid, did, h, title="F done", assignee_id=collab),
        "v": create_item(pid, did, h, title="V voided", assignee_id=collab),
    }
    set_item(db, items["a"], due_date=t - 3 * DAY)
    set_item(db, items["c"], due_date=t - DAY)
    status(client, items["d"]["id"], "in_progress", h)
    status(client, items["f"]["id"], "ready_for_review", h)
    status(client, items["f"]["id"], "closed", h)
    set_item(db, items["f"], due_date=t - DAY)
    set_item(db, items["v"], due_date=t - 5 * DAY)
    voided = client.post(f"/api/punch-items/{items['v']['id']}/void", json={"reason": "dup"}, headers=h)
    assert voided.status_code == 200
    return {"items": items}


def test_summary_counts_for_full_view_roles(client, world, scene):
    for role in ("admin", "power"):
        summary = dashboard(client, world["h"][role])["summary"]
        assert summary["projects"] == 1 and summary["archived_projects"] == 0
        assert summary["open"] == 5  # a b c d e; f closed, v voided
        assert summary["overdue"] == 2  # a c; closed f and voided v are not overdue (BR-07)
        assert summary["due_soon"] == 2  # b (today) d (tomorrow); e is two days out
        assert summary["completed_this_week"] == 1
        assert summary["week_start"] == week_start().isoformat()
    admin = dashboard(client, world["h"]["admin"])["summary"]
    assert admin["assigned_to_me"] == 2 and admin["my_overdue"] == 1  # c e / c
    power = dashboard(client, world["h"]["power"])["summary"]
    assert power["assigned_to_me"] == 0 and power["my_overdue"] == 0


def test_collaborator_sees_only_assigned_items(client, world, scene):
    data = dashboard(client, world["h"]["collab"])
    summary = data["summary"]
    assert summary["open"] == 2  # a b
    assert summary["assigned_to_me"] == 2 and summary["overdue"] == 1 and summary["my_overdue"] == 1
    assert summary["due_soon"] == 1 and summary["completed_this_week"] == 1
    assert {row["title"] for row in data["attention"]} == {"A overdue", "B due today"}
    counts = data["recent_projects"][0]["counts"]
    assert counts == {"open": 2, "in_progress": 0, "ready_for_review": 0, "closed": 1, "overdue": 1, "total": 3}
    titles = {entry["item"]["title"] for entry in data["activity"]}
    assert titles == {"A overdue", "B due today", "F done", "V voided"}  # all assigned to collab
    # /projects no longer leaks project-wide counts to a Collaborator.
    assert client.get("/api/projects", headers=world["h"]["collab"]).json()[0]["counts"] == counts


def test_reassigning_away_removes_item_from_collaborator_view(client, world, scene):
    item = scene["items"]["b"]
    current = client.get(f"/api/punch-items/{item['id']}", headers=world["h"]["admin"]).json()
    response = client.patch(
        f"/api/punch-items/{item['id']}",
        json={"version": current["version"], "assignee_id": str(world["users"]["power"].id)},
        headers=world["h"]["admin"],
    )
    assert response.status_code == 200
    data = dashboard(client, world["h"]["collab"])
    assert data["summary"]["open"] == 1 and data["summary"]["due_soon"] == 0
    assert all(entry["item"]["id"] != item["id"] for entry in data["activity"])


def test_attention_lists_mine_first_then_most_overdue(client, world, scene):
    data = dashboard(client, world["h"]["admin"])
    rows = data["attention"]
    assert data["attention_total"] == 4
    assert [row["title"] for row in rows] == ["C overdue", "A overdue", "B due today", "D due tomorrow"]
    assert rows[0]["is_mine"] and not any(row["is_mine"] for row in rows[1:])
    assert rows[0]["days_overdue"] == 1 and rows[1]["days_overdue"] == 3 and rows[1]["is_overdue"]
    assert rows[2]["days_overdue"] == 0 and not rows[2]["is_overdue"]
    assert rows[1]["assignee_name"] == world["users"]["collab"].full_name


def test_overdue_and_due_soon_boundaries(client, world, create_item, db):
    h = world["h"]["admin"]
    pid, did = world["project"].id, world["drawing"]["id"]
    t = today()
    for offset, title in [(-1, "yesterday"), (0, "today"), (1, "tomorrow"), (2, "day after")]:
        item = create_item(pid, did, h, title=title)
        set_item(db, item, due_date=t + offset * DAY)
    done = create_item(pid, did, h, title="done today")
    set_item(db, done, due_date=t, status=ItemStatus.closed, completed_at=utcnow())
    summary = dashboard(client, h)["summary"]
    assert summary["overdue"] == 1  # due today is not overdue yet
    assert summary["due_soon"] == 2  # today, tomorrow; not the closed one


def test_membership_isolation(client, world, scene, make_user, auth, db, make_project):
    # The outsider sees only their own (empty) project.
    other = dashboard(client, world["h"]["other"])
    assert other["summary"]["projects"] == 1 and other["summary"]["open"] == 0
    assert other["attention"] == [] and other["activity"] == []
    # A removed member sees nothing from that project.
    member = db.scalar(select(ProjectMember).where(ProjectMember.user_id == world["users"]["power"].id))
    member.removed_at = utcnow()
    db.commit()
    gone = dashboard(client, world["h"]["power"])
    assert gone["summary"]["projects"] == 0 and gone["summary"]["open"] == 0 and gone["activity"] == []
    assert client.get("/api/punch-items", headers=world["h"]["power"]).json()["total"] == 0
    # Archived projects drop out of the item cards but are reported separately.
    world["project"].is_archived = True
    db.commit()
    archived = dashboard(client, world["h"]["admin"])["summary"]
    assert archived["projects"] == 0 and archived["archived_projects"] == 1 and archived["open"] == 0


def test_brand_new_user_gets_an_empty_dashboard(client, make_user, auth):
    data = dashboard(client, auth(make_user("New", "Person")))
    assert data["summary"]["projects"] == 0 and data["summary"]["open"] == 0
    assert data["attention"] == [] and data["recent_projects"] == [] and data["activity"] == []
    assert len(data["trends"]) == 14 and all(p["added"] == p["open"] == p["completed"] == 0 for p in data["trends"])


@pytest.mark.parametrize("role", ["admin", "power", "collab"])
def test_card_counts_match_the_item_list(client, world, scene, role):
    h = world["h"][role]
    summary = dashboard(client, h)["summary"]
    links = {
        "open": "status=open,in_progress",
        "assigned_to_me": "assignee=me&status=open,in_progress",
        "my_overdue": "assignee=me&overdue=true",
        "overdue": "overdue=true",
        "due_soon": "due=soon",
        "completed_this_week": f"status=closed&completed_from={summary['week_start']}",
    }
    for key, query in links.items():
        listing = client.get(f"/api/punch-items?{query}", headers=h)
        assert listing.status_code == 200, listing.text
        assert listing.json()["total"] == summary[key], key
        assert all(row["project_name"] == world["project"].name for row in listing.json()["items"])


def test_item_list_rejects_unknown_filters(client, world):
    h = world["h"]["admin"]
    assert client.get("/api/punch-items?due=later", headers=h).status_code == 422
    assert client.get("/api/punch-items?assignee=someone", headers=h).status_code == 422
    assert client.get("/api/punch-items?status=pending_review", headers=h).status_code == 422


def test_activity_feed(client, world, scene, db):
    h = world["h"]["admin"]
    items = scene["items"]
    client.post(f"/api/punch-items/{items['a']['id']}/comments", json={"body": "On it"}, headers=world["h"]["collab"])
    page = client.get("/api/me/activity?limit=3", headers=h).json()
    entries = page["entries"]
    assert len(entries) == 3 and page["next_before_id"] == entries[-1]["id"]
    assert [e["id"] for e in entries] == sorted((e["id"] for e in entries), reverse=True)
    newest = entries[0]
    assert newest["action"] == "Commented" and newest["item"]["title"] == "A overdue"
    assert newest["actor"]["name"] == world["users"]["collab"].full_name
    assert newest["project"] == {"id": str(world["project"].id), "name": world["project"].name}
    assert "On it" not in str(newest["change"])  # comment bodies stay on the item page

    every = []
    before = None
    while True:
        url = "/api/me/activity?limit=4" + (f"&before_id={before}" if before else "")
        page = client.get(url, headers=h).json()
        every += page["entries"]
        before = page["next_before_id"]
        if before is None:
            break
    ids = [e["id"] for e in every]
    assert len(ids) == len(set(ids)) and ids == sorted(ids, reverse=True)
    actions = {e["action"] for e in every}
    assert {"Created", "StatusChanged", "Voided", "Commented"} <= actions
    done = next(e for e in every if e["action"] == "StatusChanged" and e["item"]["title"] == "F done")
    assert done["change"] == {"status_from": "ready_for_review", "status_to": "closed"}
    created = next(e for e in every if e["action"] == "Created" and e["item"]["title"] == "A overdue")
    assert created["change"] == {"assignee_to": world["users"]["collab"].full_name}
    # Nothing from the outsider's project, and no project-level entries.
    assert all(e["project"]["id"] == str(world["project"].id) for e in every)
    project_level = db.scalars(select(ActivityHistory).where(ActivityHistory.punch_item_id.is_(None))).all()
    assert project_level and not {e.id for e in project_level} & set(ids)


def test_activity_resolves_assignee_names(client, world, scene):
    h = world["h"]["admin"]
    item = scene["items"]["e"]
    current = client.get(f"/api/punch-items/{item['id']}", headers=h).json()
    client.patch(
        f"/api/punch-items/{item['id']}",
        json={"version": current["version"], "assignee_id": str(world["users"]["power"].id)},
        headers=h,
    )
    newest = client.get("/api/me/activity?limit=1", headers=h).json()["entries"][0]
    assert newest["action"] == "Assigned"
    assert newest["change"] == {
        "assignee_from": world["users"]["admin"].full_name,
        "assignee_to": world["users"]["power"].full_name,
    }


def test_activity_validates_paging(client, world):
    h = world["h"]["admin"]
    assert client.get("/api/me/activity?limit=0", headers=h).status_code == 422
    assert client.get("/api/me/activity?before_id=0", headers=h).status_code == 422
    assert client.get("/api/me/activity").status_code == 401
    assert client.get("/api/me/dashboard").status_code == 401


def test_visible_trends_replay(client, world, create_item, db, monkeypatch):
    """History is append-only, so instead of back-dating entries the trend's "today" moves
    five days ahead: items created now land five days back on the chart."""
    h = world["h"]["admin"]
    pid, did = world["project"].id, world["drawing"]["id"]
    member = db.scalar(select(ProjectMember).where(ProjectMember.user_id == world["users"]["admin"].id))
    old = create_item(pid, did, h, title="Old")
    create_item(pid, did, h, title="New")
    # Old is completed "three days later", i.e. two days before the shifted today. The entry uses the
    # pre-review-workflow "completed" status: old history still counts as finished work.
    db.add(
        ActivityHistory(
            project_id=pid,
            punch_item_id=uuid.UUID(old["id"]),
            project_member_id=member.id,
            action=Action.status_changed,
            timestamp=utcnow() + 3 * DAY,
            details={"changes": {"status": ["open", "completed"]}},
        )
    )
    db.commit()
    set_item(db, old, status=ItemStatus.closed, completed_at=utcnow())
    shifted = today() + 5 * DAY
    monkeypatch.setattr("app.services.trends.today", lambda: shifted)
    points = dashboard(client, h)["trends"]
    assert len(points) == 14 and points[-1]["date"] == shifted.isoformat()
    by_day = {p["date"]: p for p in points}
    day = lambda offset: (shifted - offset * DAY).isoformat()  # noqa: E731
    assert by_day[day(6)] == {"date": day(6), "added": 0, "open": 0, "completed": 0}
    assert by_day[day(5)] == {"date": day(5), "added": 2, "open": 2, "completed": 0}
    assert by_day[day(3)]["open"] == 2
    assert by_day[day(2)] == {"date": day(2), "added": 0, "open": 1, "completed": 1}
    assert by_day[day(0)]["open"] == 1  # the live count: New is still open
    # A Collaborator's trend counts only their own items: nothing is assigned to them here.
    collab = dashboard(client, world["h"]["collab"])["trends"]
    assert all(p["added"] == p["open"] == p["completed"] == 0 for p in collab)
