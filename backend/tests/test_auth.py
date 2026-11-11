"""SRS 4.1: authentication, lockout, sessions, password reset, invitations."""

import re
from datetime import timedelta

from sqlalchemy import select

from app.models import AuthToken, RefreshToken, RoleKey, User, utcnow
from app.services import email
from tests.conftest import PASSWORD, login


def token_from_outbox(kind: str) -> str:
    message = next(m for m in reversed(email.outbox) if kind in m.body)
    return re.search(r"token=([\w-]+)", message.body).group(1)


def test_login_returns_access_token_user_and_httponly_refresh_cookie(client, make_user):
    user = make_user("Dana", "Whitfield", "Dana.Whitfield@umbc.test".lower())
    response = client.post("/api/auth/login", json={"email": "DANA.WHITFIELD@umbc.test", "password": PASSWORD})
    assert response.status_code == 200
    body = response.json()
    assert body["expires_in"] == 900
    assert body["user"]["email"] == user.email
    assert set(body["user"]) == {"id", "first_name", "last_name", "email", "company", "can_create_projects"}
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie and "path=/api/auth" in cookie
    assert "max-age=604800" in cookie  # 7 days (SRS 4.1.3)


def test_invalid_credentials_and_unknown_email_look_the_same(client, make_user):
    make_user(email_address="known@umbc.test")
    known = client.post("/api/auth/login", json={"email": "known@umbc.test", "password": "wrong-password1"})
    unknown = client.post("/api/auth/login", json={"email": "nobody@umbc.test", "password": "wrong-password1"})
    assert known.status_code == unknown.status_code == 401
    assert known.json()["detail"]["code"] == unknown.json()["detail"]["code"] == "invalid_credentials"


def test_lockout_after_five_failures_for_fifteen_minutes(client, make_user, db):
    user = make_user()
    codes = [
        client.post("/api/auth/login", json={"email": user.email, "password": "nope-nope-1234"}).status_code
        for _ in range(5)
    ]
    assert codes == [401, 401, 401, 401, 423]
    locked = client.post("/api/auth/login", json={"email": user.email, "password": PASSWORD})
    assert locked.status_code == 423
    assert 0 < locked.json()["detail"]["retry_after_seconds"] <= 900
    db.refresh(user)
    user.locked_until = utcnow() - timedelta(seconds=1)
    db.commit()
    assert client.post("/api/auth/login", json={"email": user.email, "password": PASSWORD}).status_code == 200


def test_deactivated_user_cannot_log_in_or_use_tokens(client, make_user, db):
    user = make_user()
    headers = login(client, user)
    user.is_active = False
    db.commit()
    assert client.get("/api/me", headers=headers).status_code == 401
    response = client.post("/api/auth/login", json={"email": user.email, "password": PASSWORD})
    assert response.status_code == 403 and response.json()["detail"]["code"] == "account_deactivated"


def test_protected_routes_require_bearer_token(client):
    for path in ("/api/me", "/api/projects", "/api/me/punch-items", "/api/notifications"):
        response = client.get(path)
        assert response.status_code == 401
        assert response.json()["detail"]["code"] == "unauthorized"
    assert client.get("/api/me", headers={"Authorization": "Bearer not-a-jwt"}).status_code == 401


def test_refresh_rotates_cookie_and_detects_reuse(client, make_user, db):
    user = make_user()
    login(client, user)
    first_cookie = client.cookies.get("pl_refresh")
    refreshed = client.post("/api/auth/refresh")
    assert refreshed.status_code == 200 and refreshed.json()["expires_in"] == 900
    assert client.cookies.get("pl_refresh") != first_cookie
    # Replay the rotated token after the grace window: the whole session family is revoked.
    old = db.scalar(select(RefreshToken).where(RefreshToken.revoked_at.is_not(None)))
    old.revoked_at = utcnow() - timedelta(minutes=5)
    db.commit()
    client.cookies.set("pl_refresh", first_cookie, path="/api/auth")
    assert client.post("/api/auth/refresh").json()["detail"]["code"] == "refresh_invalid"
    active = db.scalars(select(RefreshToken).where(RefreshToken.revoked_at.is_(None))).all()
    assert active == []


def test_logout_revokes_refresh_token(client, make_user):
    login(client, make_user())
    assert client.post("/api/auth/logout").status_code == 204
    assert client.post("/api/auth/refresh").status_code == 401


def test_password_reset_flow_is_single_use(client, make_user, db):
    user = make_user()
    assert client.post("/api/auth/password-reset", json={"email": "ghost@umbc.test"}).status_code == 202
    assert email.outbox == []
    assert client.post("/api/auth/password-reset", json={"email": user.email}).status_code == 202
    token = token_from_outbox("reset-password")
    weak = client.post("/api/auth/password-reset/confirm", json={"token": token, "new_password": "short1"})
    assert weak.status_code == 422 and weak.json()["detail"]["code"] == "password_policy"
    ok = client.post("/api/auth/password-reset/confirm", json={"token": token, "new_password": "NewPassword2026"})
    assert ok.status_code == 204
    again = client.post("/api/auth/password-reset/confirm", json={"token": token, "new_password": "NewPassword2027"})
    assert again.status_code == 400 and again.json()["detail"]["code"] == "token_invalid"
    login(client, user, "NewPassword2026")


def test_reset_link_expires_after_sixty_minutes(client, make_user, db):
    user = make_user()
    client.post("/api/auth/password-reset", json={"email": user.email})
    token = token_from_outbox("reset-password")
    record = db.scalar(select(AuthToken))
    assert timedelta(minutes=59) < record.expires_at - record.created_at <= timedelta(minutes=60)
    record.expires_at = utcnow() - timedelta(seconds=1)
    db.commit()
    response = client.post("/api/auth/password-reset/confirm", json={"token": token, "new_password": "NewPassword2026"})
    assert response.status_code == 410 and response.json()["detail"]["code"] == "reset_token_expired"


def test_admin_invites_user_who_sets_password_and_is_signed_in(client, world, db, company):
    response = client.post(
        f"/api/projects/{world['project'].id}/members/invite",
        json={
            "first_name": "Nia",
            "last_name": "New",
            "email": "nia@umbc.test",
            "company_id": str(company.id),
            "role": "collaborator",
        },
        headers=world["h"]["admin"],
    )
    assert response.status_code == 201 and response.json()["invitation_pending"] is True
    invited = db.scalar(select(User).where(User.email == "nia@umbc.test"))
    assert invited.password_hash is None
    # Invited users cannot log in before accepting.
    assert client.post("/api/auth/login", json={"email": "nia@umbc.test", "password": PASSWORD}).status_code == 401
    token = token_from_outbox("set-password")
    record = db.scalar(select(AuthToken).where(AuthToken.user_id == invited.id))
    assert abs(record.expires_at - record.created_at - timedelta(hours=72)) < timedelta(seconds=5)
    accepted = client.post("/api/auth/invitations/accept", json={"token": token, "password": "WelcomeNia2026"})
    assert accepted.status_code == 200 and accepted.json()["user"]["email"] == "nia@umbc.test"
    projects = client.get("/api/projects", headers={"Authorization": f"Bearer {accepted.json()['access_token']}"})
    assert [p["my_role"] for p in projects.json()] == [RoleKey.collaborator.value]


def test_expired_invitation(client, world, db, company):
    client.post(
        f"/api/projects/{world['project'].id}/members/invite",
        json={"first_name": "Old", "last_name": "Link", "email": "old@umbc.test", "company_id": str(company.id)},
        headers=world["h"]["admin"],
    )
    token = token_from_outbox("set-password")
    record = db.scalar(select(AuthToken))
    record.expires_at = utcnow() - timedelta(seconds=1)
    db.commit()
    response = client.post("/api/auth/invitations/accept", json={"token": token, "password": "WelcomeOld2026"})
    assert response.status_code == 410 and response.json()["detail"]["code"] == "invitation_expired"


def test_manage_account_name_and_password(client, make_user):
    user = make_user()
    headers = login(client, user)
    updated = client.patch("/api/me", json={"first_name": "Renamed"}, headers=headers)
    assert updated.json()["first_name"] == "Renamed"
    wrong = client.post(
        "/api/me/password", json={"current_password": "nope", "new_password": "AnotherPass2026"}, headers=headers
    )
    assert wrong.status_code == 400
    ok = client.post(
        "/api/me/password", json={"current_password": PASSWORD, "new_password": "AnotherPass2026"}, headers=headers
    )
    assert ok.status_code == 204
    login(client, user, "AnotherPass2026")


def test_admin_deactivates_member_and_their_sessions_end(client, world):
    collab = world["users"]["collab"]
    response = client.patch(f"/api/users/{collab.id}", json={"is_active": False}, headers=world["h"]["admin"])
    assert response.status_code == 200 and response.json()["is_active"] is False
    assert client.get("/api/me", headers=world["h"]["collab"]).status_code == 401
    # Admins of unrelated projects cannot see or change this user.
    other = client.patch(f"/api/users/{collab.id}", json={"is_active": True}, headers=world["h"]["other"])
    assert other.status_code == 404
