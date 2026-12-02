"""Reports and exports (SRS 4.14, Section 9; Use Cases 6 and 7)."""

import io

from pypdf import PdfReader

from tests.conftest import PNG
from tests.test_files import add_photo


def start(client, world, **body):
    return client.post(f"/api/projects/{world['project'].id}/exports", json=body, headers=world["h"]["admin"])


def download(client, world, job):
    status = client.get(f"/api/exports/{job['id']}", headers=world["h"]["admin"]).json()
    assert status["status"] == "ready", status
    assert status["download_url"] and status["expires_at"]
    response = client.get(status["download_url"])
    assert response.status_code == 200
    assert "attachment" in response.headers["content-disposition"]
    return status, response.content


def test_no_items_to_export(client, world):
    response = start(client, world, kind="summary", format="pdf")
    assert response.status_code == 422 and response.json()["detail"]["message"] == "No items to export."


def test_summary_report_csv(client, world, create_item):
    h = world["h"]["admin"]
    create_item(world["project"].id, world["drawing"]["id"], h, title="Cracked tile", category="finishes")
    second = create_item(world["project"].id, world["drawing"]["id"], h, title="Exit sign dark", category="electrical")
    for version, new in enumerate(("ready_for_review", "closed"), start=1):
        response = client.patch(
            f"/api/punch-items/{second['id']}/status", json={"version": version, "status": new}, headers=h
        )
        assert response.status_code == 200, response.text
    job = start(client, world, kind="summary", format="csv")
    assert job.status_code == 202
    status, data = download(client, world, job.json())
    text = data.decode("utf-8-sig")
    assert "Generated" in text and "by Ada Admin" in text  # BR-13
    assert "Percent closed,50.0" in text
    assert "1,Cracked tile,A-101 First Floor" in text and "2,Exit sign dark" in text
    assert status["item_count"] == 2
    log = client.get(f"/api/projects/{world['project'].id}/activity?action=Exported", headers=h).json()
    assert len(log) == 1
    notes = client.get("/api/notifications", headers=h).json()["items"]
    assert notes[0]["type"] == "export_ready"


def test_assignee_overdue_report_pdf(client, world, create_item, db):
    import uuid
    from datetime import timedelta

    from app.models import PunchItem
    from app.services.dates import today

    h = world["h"]["admin"]
    late = create_item(world["project"].id, world["drawing"]["id"], h, assignee_id=str(world["users"]["collab"].id))
    record = db.get(PunchItem, uuid.UUID(late["id"]))
    record.due_date = today() - timedelta(days=4)
    db.commit()
    _, data = download(client, world, start(client, world, kind="assignee_overdue", format="pdf").json())
    text = "".join(page.extract_text() for page in PdfReader(io.BytesIO(data)).pages)
    assert "Cal Collab" in text and "Leaking sink trap" in text and "Generated" in text


def test_annotated_drawing_export_has_pins_as_pdf_annotations(client, world, create_item):
    h = world["h"]["admin"]
    first = create_item(world["project"].id, world["drawing"]["id"], h, assignee_id=str(world["users"]["collab"].id))
    create_item(world["project"].id, world["drawing"]["id"], h, title="Second issue")
    add_photo(client, first, h, data=PNG)
    client.post(f"/api/punch-items/{first['id']}/comments", json={"body": "Plumber booked"}, headers=h)
    client.post(
        f"/api/drawings/{world['drawing']['id']}/markups",
        json={"markup_type": "rectangle", "geometry": {"x": 0.1, "y": 0.1, "w": 0.3, "h": 0.2}},
        headers=h,
    )
    job = start(client, world, kind="drawing_pdf", format="pdf", drawing_id=world["drawing"]["id"])
    _, data = download(client, world, job.json())
    reader = PdfReader(io.BytesIO(data))
    sheet = reader.pages[0]
    notes = [a.get_object() for a in sheet["/Annots"]]
    assert len(notes) == 2 and all(n["/Subtype"] == "/Text" for n in notes)
    assert "Assignee: Cal Collab" in notes[0]["/Contents"] and "Status: Open" in notes[0]["/Contents"]
    details = "".join(page.extract_text() for page in reader.pages[1:])
    assert "#1 Leaking sink trap" in details and "Plumber booked" in details and "Generated" in details
    assert len(reader.pages) >= 2


def test_export_respects_filters_and_admin_only(client, world, create_item):
    h = world["h"]["admin"]
    create_item(world["project"].id, world["drawing"]["id"], h, title="Plumbing one", category="plumbing")
    create_item(world["project"].id, world["drawing"]["id"], h, title="Electrical one", category="electrical")
    job = start(client, world, kind="summary", format="csv", filters={"category": ["electrical"]})
    _, data = download(client, world, job.json())
    text = data.decode("utf-8-sig")
    assert "Electrical one" in text and "Plumbing one" not in text
    denied = client.post(
        f"/api/projects/{world['project'].id}/exports", json={"kind": "summary"}, headers=world["h"]["power"]
    )
    assert denied.status_code == 403
    pdf_csv = start(client, world, kind="drawing_pdf", format="csv", drawing_id=world["drawing"]["id"])
    assert pdf_csv.status_code == 422
