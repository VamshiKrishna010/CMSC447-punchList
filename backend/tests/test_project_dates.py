from app.models import RoleKey


def test_project_dates_persist_and_validate_partial_updates(client, make_user, make_project, auth):
    admin = make_user()
    make_project({admin: RoleKey.admin})
    headers = auth(admin)
    response = client.post(
        "/api/projects",
        headers=headers,
        json={
            "name": "Scheduled project",
            "start_date": "2026-10-23",
            "end_date": "2026-12-31",
        },
    )
    assert response.status_code == 201, response.text
    project_id = response.json()["id"]
    url = f"/api/projects/{project_id}"
    assert client.get(url, headers=headers).json()["start_date"] == "2026-10-23"
    assert client.get("/api/projects", headers=headers).json()[0]["end_date"] == "2026-12-31"
    assert client.patch(url, headers=headers, json={"end_date": "2026-10-01"}).status_code == 422
    assert client.patch(url, headers=headers, json={"start_date": "2027-01-01"}).status_code == 422
    assert client.get(url, headers=headers).json()["end_date"] == "2026-12-31"
    assert client.patch(url, headers=headers, json={"end_date": None}).json()["end_date"] is None
    assert (
        client.post(
            "/api/projects",
            headers=headers,
            json={
                "name": "Invalid dates",
                "start_date": "2026-12-31",
                "end_date": "2026-10-23",
            },
        ).status_code
        == 422
    )
