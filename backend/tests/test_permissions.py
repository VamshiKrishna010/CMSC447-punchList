"""SRS 8.1.3: every role is checked against every protected action (Table 4.1), and
SRS 8.1.4: changing an ID in a request never exposes another project's data."""

import pytest

from tests.conftest import PNG

ROLES = ("admin", "power", "collab")


@pytest.fixture
def scene(world, client, create_item):
    """An item assigned to the collaborator and one assigned to nobody."""
    project, drawing = world["project"], world["drawing"]
    mine = create_item(project.id, drawing["id"], world["h"]["admin"], assignee_id=str(world["users"]["collab"].id))
    unassigned = create_item(project.id, drawing["id"], world["h"]["admin"], title="Unassigned item")
    return {**world, "mine": mine, "unassigned": unassigned}


def _move(client, scene, item, *statuses):
    """Walk an item through statuses as the Admin and return its latest state."""
    headers = scene["h"]["admin"]
    for status in statuses:
        current = client.get(f"/api/punch-items/{item['id']}", headers=headers).json()
        response = client.patch(
            f"/api/punch-items/{item['id']}/status",
            json={"version": current["version"], "status": status},
            headers=headers,
        )
        assert response.status_code == 200, response.text
    return client.get(f"/api/punch-items/{item['id']}", headers=headers).json()


# Actions on an item that must first be in a given state: the status path to get there.
SETUP = {
    "approve item": ("ready_for_review",),
    "reject item": ("ready_for_review",),
    "reopen closed item": ("ready_for_review", "closed"),
}


ACTIONS = {
    # action: (callable(client, scene, headers) -> response, roles allowed)
    "edit project": (
        lambda c, s, h: c.patch(f"/api/projects/{s['project'].id}", json={"name": "Renamed"}, headers=h),
        {"admin"},
    ),
    "view members": (
        lambda c, s, h: c.get(f"/api/projects/{s['project'].id}/members", headers=h),
        {"admin", "power", "collab"},
    ),
    "add member": (
        lambda c, s, h: c.post(
            f"/api/projects/{s['project'].id}/members", json={"user_id": str(s["users"]["other"].id)}, headers=h
        ),
        {"admin"},
    ),
    "project activity log": (lambda c, s, h: c.get(f"/api/projects/{s['project'].id}/activity", headers=h), {"admin"}),
    "upload drawing": (
        lambda c, s, h: c.post(
            f"/api/projects/{s['project'].id}/drawings/upload-url",
            json={"file_name": "b.pdf", "content_type": "application/pdf", "size_bytes": 1000},
            headers=h,
        ),
        {"admin"},
    ),
    "rename drawing": (
        lambda c, s, h: c.patch(f"/api/drawings/{s['drawing']['id']}", json={"name": "New"}, headers=h),
        {"admin"},
    ),
    "view drawing": (
        lambda c, s, h: c.get(f"/api/drawings/{s['drawing']['id']}", headers=h),
        {"admin", "power", "collab"},
    ),
    "view all items": (
        lambda c, s, h: c.get(f"/api/projects/{s['project'].id}/punch-items", headers=h),
        {"admin", "power", "collab"},
    ),
    "create item": (
        lambda c, s, h: c.post(
            f"/api/projects/{s['project'].id}/punch-items",
            json={"title": "New", "category": "other", "pin": {"drawing_id": s["drawing"]["id"], "x": 0.5, "y": 0.5}},
            headers=h,
        ),
        {"admin", "power"},
    ),
    "edit item details": (
        lambda c, s, h: c.patch(
            f"/api/punch-items/{s['unassigned']['id']}", json={"version": 1, "title": "Edited"}, headers=h
        ),
        {"admin", "power"},
    ),
    "move pin": (
        lambda c, s, h: c.patch(f"/api/pins/{s['unassigned']['pin']['id']}", json={"x": 0.1, "y": 0.1}, headers=h),
        {"admin", "power"},
    ),
    "assign item": (
        lambda c, s, h: c.patch(
            f"/api/punch-items/{s['unassigned']['id']}",
            json={"version": 1, "assignee_id": str(s["users"]["power"].id)},
            headers=h,
        ),
        {"admin", "power"},
    ),
    "status of unassigned item": (
        lambda c, s, h: c.patch(
            f"/api/punch-items/{s['unassigned']['id']}/status", json={"version": 1, "status": "in_progress"}, headers=h
        ),
        {"admin", "power"},
    ),
    "status of own assigned item": (
        lambda c, s, h: c.patch(
            f"/api/punch-items/{s['mine']['id']}/status", json={"version": 1, "status": "in_progress"}, headers=h
        ),
        {"admin", "power", "collab"},
    ),
    "approve item": (
        lambda c, s, h: c.patch(
            f"/api/punch-items/{s['done']['id']}/status",
            json={"version": s["done"]["version"], "status": "closed"},
            headers=h,
        ),
        {"admin"},
    ),
    "reject item": (
        lambda c, s, h: c.patch(
            f"/api/punch-items/{s['done']['id']}/status",
            json={"version": s["done"]["version"], "status": "in_progress", "reason": "Redo"},
            headers=h,
        ),
        {"admin"},
    ),
    "reopen closed item": (
        lambda c, s, h: c.patch(
            f"/api/punch-items/{s['done']['id']}/status",
            json={"version": s["done"]["version"], "status": "open", "reason": "Not fixed"},
            headers=h,
        ),
        {"admin"},
    ),
    "comment": (
        lambda c, s, h: c.post(f"/api/punch-items/{s['unassigned']['id']}/comments", json={"body": "Hi"}, headers=h),
        {"admin", "power", "collab"},
    ),
    "add photo": (
        lambda c, s, h: c.post(
            f"/api/punch-items/{s['unassigned']['id']}/media/upload-url",
            json={"file_name": "p.png", "content_type": "image/png", "size_bytes": len(PNG)},
            headers=h,
        ),
        {"admin", "power", "collab"},
    ),
    "create markup": (
        lambda c, s, h: c.post(
            f"/api/drawings/{s['drawing']['id']}/markups",
            json={"markup_type": "rectangle", "geometry": {"x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2}},
            headers=h,
        ),
        {"admin", "power"},
    ),
    "void item": (
        lambda c, s, h: c.post(f"/api/punch-items/{s['unassigned']['id']}/void", json={"reason": "Dup"}, headers=h),
        {"admin"},
    ),
    "export report": (
        lambda c, s, h: c.post(
            f"/api/projects/{s['project'].id}/exports", json={"kind": "summary", "format": "csv"}, headers=h
        ),
        {"admin"},
    ),
}


@pytest.mark.parametrize("role", ROLES)
@pytest.mark.parametrize("action", list(ACTIONS))
def test_permission_matrix(client, scene, action, role):
    scene["done"] = _move(client, scene, scene["unassigned"], *SETUP[action]) if action in SETUP else None
    call, allowed = ACTIONS[action]
    response = call(client, scene, scene["h"][role])
    if role == "collab" and action in {
        "edit item details",
        "move pin",
        "assign item",
        "status of unassigned item",
        "approve item",
        "reject item",
        "reopen closed item",
        "comment",
        "add photo",
        "void item",
    }:
        assert response.status_code == 404
        return
    if role in allowed:
        assert response.status_code < 400, f"{role} should be allowed to {action}: {response.text}"
    else:
        assert response.status_code == 403, f"{role} must get 403 for {action}: {response.status_code}"
        assert response.json()["detail"]["code"] == "forbidden"


def test_roles_are_per_project(client, make_user, make_project, auth):
    """One user can hold different roles on different projects (SRS 4.2.2)."""
    from app.models import RoleKey

    user = make_user()
    first = make_project({user: RoleKey.admin}, name="Admin here")
    second = make_project({user: RoleKey.collaborator}, name="Collaborator here")
    headers = auth(user)
    roles = {p["name"]: p["my_role"] for p in client.get("/api/projects", headers=headers).json()}
    assert roles == {"Admin here": "admin", "Collaborator here": "collaborator"}
    assert client.patch(f"/api/projects/{first.id}", json={"name": "x"}, headers=headers).status_code == 200
    assert client.patch(f"/api/projects/{second.id}", json={"name": "x"}, headers=headers).status_code == 403


def test_role_change_takes_effect_on_next_request(client, scene):
    members = client.get(f"/api/projects/{scene['project'].id}/members", headers=scene["h"]["admin"]).json()
    collab = next(m for m in members if m["user_id"] == str(scene["users"]["collab"].id))
    create = ACTIONS["create item"][0]
    assert create(client, scene, scene["h"]["collab"]).status_code == 403
    client.patch(
        f"/api/projects/{scene['project'].id}/members/{collab['id']}",
        json={"role": "power_collaborator"},
        headers=scene["h"]["admin"],
    )
    assert create(client, scene, scene["h"]["collab"]).status_code == 201


def test_project_keeps_at_least_one_admin(client, scene):
    members = client.get(f"/api/projects/{scene['project'].id}/members", headers=scene["h"]["admin"]).json()
    admin = next(m for m in members if m["role"] == "admin")
    url = f"/api/projects/{scene['project'].id}/members/{admin['id']}"
    assert client.patch(url, json={"role": "collaborator"}, headers=scene["h"]["admin"]).status_code == 409
    assert client.delete(url, headers=scene["h"]["admin"]).status_code == 409


def test_removed_member_loses_access_and_assignments(client, scene):
    members = client.get(f"/api/projects/{scene['project'].id}/members", headers=scene["h"]["admin"]).json()
    collab = next(m for m in members if m["user_id"] == str(scene["users"]["collab"].id))
    assert (
        client.delete(
            f"/api/projects/{scene['project'].id}/members/{collab['id']}", headers=scene["h"]["admin"]
        ).status_code
        == 204
    )
    assert client.get(f"/api/projects/{scene['project'].id}", headers=scene["h"]["collab"]).status_code == 404
    item = client.get(f"/api/punch-items/{scene['mine']['id']}", headers=scene["h"]["admin"]).json()
    assert item["assignee_id"] is None


def test_outsider_cannot_reach_any_project_resource_by_id(client, scene, db):
    """SRS 8.1.4 / BR-05: non-members get 404 for every ID-addressed resource."""
    h = scene["h"]["other"]
    project_id, item, drawing = scene["project"].id, scene["mine"], scene["drawing"]
    comment = client.post(
        f"/api/punch-items/{item['id']}/comments", json={"body": "x"}, headers=scene["h"]["admin"]
    ).json()
    export = client.post(
        f"/api/projects/{project_id}/exports", json={"kind": "summary", "format": "csv"}, headers=scene["h"]["admin"]
    ).json()
    attempts = [
        client.get(f"/api/projects/{project_id}", headers=h),
        client.get(f"/api/projects/{project_id}/members", headers=h),
        client.get(f"/api/projects/{project_id}/punch-items", headers=h),
        client.get(f"/api/projects/{project_id}/drawings", headers=h),
        client.post(
            f"/api/projects/{project_id}/punch-items",
            json={"title": "x", "category": "other", "pin": {"drawing_id": drawing["id"], "x": 0, "y": 0}},
            headers=h,
        ),
        client.get(f"/api/punch-items/{item['id']}", headers=h),
        client.patch(f"/api/punch-items/{item['id']}", json={"version": 1, "title": "x"}, headers=h),
        client.patch(f"/api/punch-items/{item['id']}/status", json={"version": 1, "status": "closed"}, headers=h),
        client.get(f"/api/punch-items/{item['id']}/history", headers=h),
        client.get(f"/api/punch-items/{item['id']}/comments", headers=h),
        client.patch(f"/api/comments/{comment['id']}", json={"body": "x"}, headers=h),
        client.get(f"/api/drawings/{drawing['id']}", headers=h),
        client.patch(f"/api/pins/{item['pin']['id']}", json={"x": 0.1, "y": 0.1}, headers=h),
        client.get(f"/api/exports/{export['id']}", headers=h),
    ]
    assert [r.status_code for r in attempts] == [404] * len(attempts)
    assert all(r.json()["detail"]["code"] == "not_found" for r in attempts)
    names = [p["name"] for p in client.get("/api/projects", headers=h).json()]
    assert names == ["Someone else's project"]


def test_pin_cannot_be_placed_on_another_projects_drawing(client, scene, make_project, upload_drawing):
    other_project = client.get("/api/projects", headers=scene["h"]["other"]).json()[0]
    foreign = upload_drawing(other_project["id"], scene["h"]["other"])
    response = client.post(
        f"/api/projects/{scene['project'].id}/punch-items",
        json={"title": "x", "category": "other", "pin": {"drawing_id": foreign["id"], "x": 0.5, "y": 0.5}},
        headers=scene["h"]["admin"],
    )
    assert response.status_code == 422


def test_notifications_are_private_to_recipient(client, scene):
    notes = client.get("/api/notifications", headers=scene["h"]["collab"]).json()["items"]
    assert notes, "collaborator was notified of the assignment"
    response = client.patch(f"/api/notifications/{notes[0]['id']}", json={"is_read": True}, headers=scene["h"]["admin"])
    assert response.status_code == 404


def test_activity_filter_by_non_member_returns_nothing(client, world, db):
    """Filtering the log by someone outside the project used to return the system's entries."""
    import uuid

    from app.models import Action
    from app.services import activity

    activity.log(db, project_id=world["project"].id, action=Action.edited, actor=None, details={"by": "system"})
    db.commit()
    url = f"/api/projects/{world['project'].id}/activity"
    h = world["h"]["admin"]
    assert any(entry["actor"] is None for entry in client.get(url, headers=h).json())
    for outsider in (world["users"]["other"].id, uuid.uuid4()):
        response = client.get(url, params={"user_id": str(outsider)}, headers=h)
        assert response.status_code == 200
        assert response.json() == []
    admin_only = client.get(url, params={"user_id": str(world["users"]["admin"].id)}, headers=h).json()
    assert all(entry["actor"] and entry["actor"]["id"] == str(world["users"]["admin"].id) for entry in admin_only)
