"""Drawings and media through pre-signed URLs (SRS 4.4, 4.6, 8.1.5, 8.2.3; Use Cases 1 and 5)."""

from datetime import timedelta

from app.models import utcnow
from app.security import sign_payload
from tests.conftest import PNG, pdf_bytes, upload


def drawing_url(client, project_id, headers, **overrides):
    body = {"file_name": "a.pdf", "content_type": "application/pdf", "size_bytes": 1000, **overrides}
    return client.post(f"/api/projects/{project_id}/drawings/upload-url", json=body, headers=headers)


def test_drawing_upload_records_metadata_and_thumbnail(client, world, upload_drawing):
    drawing = upload_drawing(world["project"].id, world["h"]["admin"], pages=3, name="M-201 Mechanical")
    assert drawing["page_count"] == 3 and drawing["uploaded_by"] == "Ada Admin"
    assert drawing["thumbnail_url"], "page-1 thumbnail generated (SRS 4.4.2)"
    thumb = client.get(drawing["thumbnail_url"])
    assert thumb.status_code == 200 and thumb.content.startswith(b"\x89PNG")
    detail = client.get(f"/api/drawings/{drawing['id']}", headers=world["h"]["collab"]).json()
    pdf = client.get(detail["file_url"])
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    listed = client.get(f"/api/projects/{world['project'].id}/drawings", headers=world["h"]["collab"]).json()
    assert {d["name"] for d in listed} == {"A-101 First Floor", "M-201 Mechanical"}


def test_drawing_rejections_name_the_reason(client, world):
    h = world["h"]["admin"]
    wrong_type = drawing_url(client, world["project"].id, h, file_name="a.png", content_type="image/png")
    assert wrong_type.status_code == 422 and wrong_type.json()["detail"]["message"] == "Drawings must be PDF files."
    too_big = drawing_url(client, world["project"].id, h, size_bytes=100 * 1024 * 1024 + 1)
    assert too_big.json()["detail"]["message"] == "File is larger than 100 MB."
    # A file claiming to be a PDF that isn't one is rejected after upload, and nothing is recorded.
    info = drawing_url(client, world["project"].id, h).json()
    upload(client, info, b"this is not a pdf")
    fake = client.post(
        f"/api/projects/{world['project'].id}/drawings", json={"key": info["key"], "name": "Fake"}, headers=h
    )
    assert fake.status_code == 422 and fake.json()["detail"]["code"] == "file_type"


def test_no_record_until_upload_is_confirmed(client, world):
    h = world["h"]["admin"]
    info = drawing_url(client, world["project"].id, h).json()
    missing = client.post(
        f"/api/projects/{world['project'].id}/drawings", json={"key": info["key"], "name": "x"}, headers=h
    )
    assert missing.status_code == 409 and missing.json()["detail"]["message"] == "Upload failed, retry?"
    foreign = client.post(
        f"/api/projects/{world['project'].id}/drawings", json={"key": "drawings/other/evil.pdf", "name": "x"}, headers=h
    )
    assert foreign.status_code == 422


def test_signed_urls_are_scoped_and_expire(client, world):
    h = world["h"]["admin"]
    info = drawing_url(client, world["project"].id, h).json()
    path = "/api" + info["upload_url"].removeprefix("/api")
    wrong_type = client.put(path, content=pdf_bytes(), headers={"Content-Type": "text/plain"})
    assert wrong_type.status_code == 415
    expired = sign_payload(
        {"k": info["key"], "op": "put", "ct": "application/pdf", "max": 10_000}, utcnow() - timedelta(seconds=1)
    )
    assert (
        client.put(f"/api/files/{expired}", content=b"%PDF-", headers={"Content-Type": "application/pdf"}).status_code
        == 403
    )
    tampered = path[:-3] + ("aaa" if not path.endswith("aaa") else "bbb")
    assert client.put(tampered, content=b"%PDF-", headers={"Content-Type": "application/pdf"}).status_code == 403
    # A download token cannot be used to upload, and vice versa.
    get_token = sign_payload({"k": info["key"], "op": "get"}, utcnow() + timedelta(minutes=5))
    assert (
        client.put(f"/api/files/{get_token}", content=b"x", headers={"Content-Type": "application/pdf"}).status_code
        == 403
    )
    assert client.get(path).status_code == 403
    # Even a validly signed key cannot escape the storage root.
    traversal = sign_payload({"k": "../../etc/passwd", "op": "get"}, utcnow() + timedelta(minutes=5))
    assert client.get(f"/api/files/{traversal}").status_code == 403


def test_upload_size_is_enforced_by_the_signed_url(client, world):
    h = world["h"]["admin"]
    item = client.post(
        f"/api/projects/{world['project'].id}/punch-items",
        json={"title": "t", "category": "other", "pin": {"drawing_id": world["drawing"]["id"], "x": 0.1, "y": 0.1}},
        headers=h,
    ).json()
    token = sign_payload(
        {"k": f"media/{world['project'].id}/{item['id']}/x.png", "op": "put", "ct": "image/png", "max": 10},
        utcnow() + timedelta(minutes=5),
    )
    response = client.put(f"/api/files/{token}", content=PNG, headers={"Content-Type": "image/png"})
    assert response.status_code == 413


def add_photo(client, item, headers, data=PNG, content_type="image/png", name="p.png"):
    info = client.post(
        f"/api/punch-items/{item['id']}/media/upload-url",
        json={"file_name": name, "content_type": content_type, "size_bytes": len(data)},
        headers=headers,
    )
    if info.status_code != 200:
        return info
    upload(client, info.json(), data)
    return client.post(
        f"/api/punch-items/{item['id']}/media", json={"key": info.json()["key"], "file_name": name}, headers=headers
    )


def test_media_attach_view_limit_and_remove(client, world, create_item):
    admin, collab = world["h"]["admin"], world["h"]["collab"]
    item = create_item(world["project"].id, world["drawing"]["id"], admin, assignee_id=str(world["users"]["collab"].id))
    added = add_photo(client, item, collab)
    assert added.status_code == 201 and added.json()["uploaded_by"]["name"] == "Cal Collab"
    assert client.get(added.json()["url"]).content == PNG
    detail = client.get(f"/api/punch-items/{item['id']}", headers=admin).json()
    assert detail["media_count"] == 1 and len(detail["media"]) == 1
    for _ in range(9):
        assert add_photo(client, item, admin).status_code == 201
    limit = add_photo(client, item, admin)
    assert limit.status_code == 409 and limit.json()["detail"]["message"] == "Maximum of 10 photos per item."
    # Only the uploader or an Admin may remove media.
    power_try = client.delete(f"/api/media/{added.json()['id']}", headers=world["h"]["power"])
    assert power_try.status_code == 403
    assert client.delete(f"/api/media/{added.json()['id']}", headers=collab).status_code == 204
    history = [e["action"] for e in client.get(f"/api/punch-items/{item['id']}/history", headers=admin).json()]
    assert history[0] == "MediaRemoved" and history.count("MediaAdded") == 10


def test_media_type_rules(client, world, create_item):
    h = world["h"]["admin"]
    item = create_item(world["project"].id, world["drawing"]["id"], h)
    gif = add_photo(client, item, h, content_type="image/gif", name="a.gif")
    assert gif.status_code == 422 and "JPEG, PNG, or HEIC" in gif.json()["detail"]["message"]
    huge = client.post(
        f"/api/punch-items/{item['id']}/media/upload-url",
        json={"file_name": "v.mp4", "content_type": "video/mp4", "size_bytes": 201 * 1024 * 1024},
        headers=h,
    )
    assert huge.json()["detail"]["message"] == "Videos must be 200 MB or smaller."
    lying = add_photo(client, item, h, data=b"not really a png at all", name="fake.png")
    assert lying.status_code == 422


def test_markups_vector_ratio_and_ownership(client, world):
    d = world["drawing"]["id"]
    body = {
        "markup_type": "arrow",
        "geometry": {"x1": 0.1, "y1": 0.1, "x2": 0.4, "y2": 0.3},
        "color": "#7C3AED",
        "stroke_width": 4,
    }
    created = client.post(f"/api/drawings/{d}/markups", json=body, headers=world["h"]["power"])
    assert created.status_code == 201
    bad = client.post(
        f"/api/drawings/{d}/markups",
        json={**body, "geometry": {"x1": 2, "y1": 0, "x2": 0, "y2": 0}},
        headers=world["h"]["power"],
    )
    assert bad.status_code == 422
    off_palette = client.post(
        f"/api/drawings/{d}/markups", json={**body, "color": "#123456"}, headers=world["h"]["power"]
    )
    assert off_palette.status_code == 422
    assert client.get(f"/api/drawings/{d}/markups", headers=world["h"]["collab"]).json()[0]["markup_type"] == "arrow"
    markup_id = created.json()["id"]
    assert client.delete(f"/api/markups/{markup_id}", headers=world["h"]["collab"]).status_code == 403
    assert client.delete(f"/api/markups/{markup_id}", headers=world["h"]["admin"]).status_code == 204


def test_markup_edits_are_checked_like_new_markups(client, world):
    """A non-preset color, width or out-of-range point on PATCH is a 422, not a 500."""
    d = world["drawing"]["id"]
    h = world["h"]["power"]
    body = {"markup_type": "arrow", "geometry": {"x1": 0.1, "y1": 0.1, "x2": 0.4, "y2": 0.3}}
    markup_id = client.post(f"/api/drawings/{d}/markups", json=body, headers=h).json()["id"]
    for bad in ({"color": "#123456"}, {"stroke_width": 3}, {"geometry": {"x1": 2, "y1": 0, "x2": 0, "y2": 0}}):
        assert client.patch(f"/api/markups/{markup_id}", json=bad, headers=h).status_code == 422
    edited = client.patch(f"/api/markups/{markup_id}", json={"color": "#db2777", "stroke_width": 1}, headers=h)
    assert edited.status_code == 200
    assert (edited.json()["color"], edited.json()["stroke_width"]) == ("#DB2777", 1)


def test_drawing_with_items_can_only_be_archived(client, world, create_item, upload_drawing):
    """BR-09: a drawing that has punch items can never be permanently deleted."""
    h = world["h"]["admin"]
    item = create_item(world["project"].id, world["drawing"]["id"], h)
    blocked = client.delete(f"/api/drawings/{world['drawing']['id']}", headers=h)
    assert blocked.status_code == 409 and blocked.json()["detail"]["code"] == "drawing_has_items"
    # Items can't lose their pin (BR-01), so the drawing can't be emptied out and then deleted.
    unpin = client.delete(f"/api/pins/{item['pin']['id']}", headers=h)
    assert unpin.status_code == 409 and unpin.json()["detail"]["code"] == "pin_required"
    assert (
        client.post(f"/api/punch-items/{item['id']}/void", json={"reason": "Duplicate"}, headers=h).status_code == 200
    )
    again = client.delete(f"/api/drawings/{world['drawing']['id']}", headers=h)
    assert again.status_code == 409 and again.json()["detail"]["code"] == "drawing_has_items"
    assert client.get(f"/api/punch-items/{item['id']}", headers=h).json()["pin"]["id"] == item["pin"]["id"]
    empty = upload_drawing(world["project"].id, h, name="Unused sheet")
    assert client.delete(f"/api/drawings/{empty['id']}", headers=h).status_code == 204
    archived = client.patch(f"/api/drawings/{world['drawing']['id']}", json={"is_archived": True}, headers=h)
    assert archived.json()["is_archived"] is True
    assert client.get(f"/api/projects/{world['project'].id}/drawings", headers=h).json() == []
