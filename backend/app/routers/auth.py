"""Authentication (SRS 4.1). Access token in the body; refresh token in an httpOnly cookie."""

import math
from datetime import timedelta

from fastapi import APIRouter, Request, Response
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..config import get_settings
from ..deps import DB
from ..errors import ApiError
from ..models import AuthToken, RefreshToken, TokenPurpose, User, utcnow
from ..schemas import InvitationAcceptIn, LoginIn, LoginOut, RefreshOut, ResetConfirmIn, ResetRequestIn
from ..security import create_access_token, hash_password, hash_token, new_opaque_token, verify_password
from ..serializers import current_user_out
from ..services.email import send_email

router = APIRouter(prefix="/auth", tags=["auth"])


def _issue_session(db: Session, response: Response, user: User) -> LoginOut:
    """Create an access token and a rotating refresh token cookie."""
    settings = get_settings()
    token, digest = new_opaque_token()
    db.add(
        RefreshToken(
            user_id=user.id,
            token_hash=digest,
            expires_at=utcnow() + timedelta(days=settings.refresh_token_days),
        )
    )
    db.commit()
    response.set_cookie(
        settings.refresh_cookie_name,
        token,
        max_age=settings.refresh_token_days * 86400,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="strict",
        path=settings.refresh_cookie_path,
    )
    return LoginOut(
        access_token=create_access_token(user.id),
        expires_in=settings.access_token_seconds,
        user=current_user_out(db, user),
    )


def _clear_cookie(response: Response) -> None:
    settings = get_settings()
    response.delete_cookie(
        settings.refresh_cookie_name,
        path=settings.refresh_cookie_path,
        secure=settings.cookie_secure,
        httponly=True,
        samesite="strict",
    )


@router.post("/login", response_model=LoginOut)
def login(body: LoginIn, response: Response, db: DB):
    """Email + password sign-in with a 5-attempt, 15-minute lockout (SRS 4.1.3, 4.1.4, 4.1.7)."""
    settings = get_settings()
    user = db.scalar(select(User).where(User.email == body.email.strip().lower()))
    now = utcnow()
    if user and user.locked_until and user.locked_until > now:
        retry = math.ceil((user.locked_until - now).total_seconds())
        raise ApiError(423, "account_locked", "Too many failed attempts.", retry_after_seconds=retry)
    if not verify_password(body.password, user.password_hash if user else None):
        if user:
            if user.locked_until and user.locked_until <= now:
                user.failed_login_count = 0
                user.locked_until = None
            user.failed_login_count += 1
            if user.failed_login_count >= settings.login_max_attempts:
                user.locked_until = now + timedelta(minutes=settings.login_lock_minutes)
                db.commit()
                raise ApiError(
                    423,
                    "account_locked",
                    "Too many failed attempts.",
                    retry_after_seconds=settings.login_lock_minutes * 60,
                )
            db.commit()
        raise ApiError(401, "invalid_credentials", "Email or password is incorrect.")
    if not user.is_active:
        raise ApiError(403, "account_deactivated", "This account has been deactivated.")
    user.failed_login_count = 0
    user.locked_until = None
    return _issue_session(db, response, user)


@router.post("/refresh", response_model=RefreshOut)
def refresh(request: Request, response: Response, db: DB):
    """Rotate the refresh cookie and return a new access token."""
    settings = get_settings()
    raw = request.cookies.get(settings.refresh_cookie_name)
    record = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_token(raw))) if raw else None
    now = utcnow()
    # Two tabs may refresh with the same cookie at once; allow a short grace window.
    in_grace = bool(record and record.revoked_at and now - record.revoked_at < timedelta(seconds=30))
    if not record or (record.revoked_at and not in_grace) or record.expires_at <= now:
        if record and record.revoked_at:
            # Reuse of a rotated token suggests theft: revoke the whole family for this user.
            db.execute(
                update(RefreshToken)
                .where(RefreshToken.user_id == record.user_id, RefreshToken.revoked_at.is_(None))
                .values(revoked_at=now)
            )
            db.commit()
        _clear_cookie(response)
        raise ApiError(401, "refresh_invalid", "Your session has ended. Sign in again.")
    user = db.get(User, record.user_id)
    if not user or not user.is_active:
        record.revoked_at = now
        db.commit()
        raise ApiError(401, "refresh_invalid", "Your session has ended. Sign in again.")
    if not record.revoked_at:
        record.revoked_at = now
    session = _issue_session(db, response, user)
    return RefreshOut(access_token=session.access_token, expires_in=session.expires_in)


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, db: DB):
    settings = get_settings()
    raw = request.cookies.get(settings.refresh_cookie_name)
    if raw:
        record = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_token(raw)))
        if record and not record.revoked_at:
            record.revoked_at = utcnow()
            db.commit()
    _clear_cookie(response)
    response.status_code = 204
    return response


def create_emailed_token(db: Session, user: User, purpose: TokenPurpose) -> str:
    settings = get_settings()
    lifetime = (
        timedelta(minutes=settings.reset_token_minutes)
        if purpose == TokenPurpose.password_reset
        else timedelta(hours=settings.invitation_token_hours)
    )
    # A new link replaces any earlier unused link of the same kind.
    db.execute(
        update(AuthToken)
        .where(AuthToken.user_id == user.id, AuthToken.purpose == purpose, AuthToken.used_at.is_(None))
        .values(used_at=utcnow())
    )
    token, digest = new_opaque_token()
    db.add(AuthToken(user_id=user.id, purpose=purpose, token_hash=digest, expires_at=utcnow() + lifetime))
    return token


@router.post("/password-reset", status_code=202)
def request_password_reset(body: ResetRequestIn, response: Response, db: DB):
    """Always 202 so the response never reveals whether an account exists (SRS 4.1.5)."""
    settings = get_settings()
    user = db.scalar(select(User).where(User.email == str(body.email).lower()))
    if user and user.is_active and user.password_hash:
        token = create_emailed_token(db, user, TokenPurpose.password_reset)
        db.commit()
        send_email(
            user.email,
            "Reset your PunchList password",
            f"Hi {user.first_name},\n\nUse this link within {settings.reset_token_minutes} minutes to choose a "
            f"new password. It works once.\n\n{settings.app_base_url}/reset-password?token={token}\n\n"
            "If you didn't ask for this, you can ignore this email.",
        )
    response.status_code = 202
    return response


def _consume_token(db: Session, raw: str, purpose: TokenPurpose, expired_code: str) -> tuple[AuthToken, User]:
    record = db.scalar(select(AuthToken).where(AuthToken.token_hash == hash_token(raw)))
    if not record or record.purpose != purpose or record.used_at:
        raise ApiError(400, "token_invalid", "This link is not valid. Request a new one.")
    if record.expires_at <= utcnow():
        raise ApiError(410, expired_code, "This link has expired. Request a new one.")
    user = db.get(User, record.user_id)
    if not user or not user.is_active:
        raise ApiError(400, "token_invalid", "This link is not valid. Request a new one.")
    record.used_at = utcnow()
    return record, user


def _revoke_sessions(db: Session, user: User) -> None:
    db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=utcnow())
    )


@router.post("/password-reset/confirm", status_code=204)
def confirm_password_reset(body: ResetConfirmIn, response: Response, db: DB):
    _, user = _consume_token(db, body.token, TokenPurpose.password_reset, "reset_token_expired")
    user.password_hash = hash_password(body.new_password)
    user.failed_login_count = 0
    user.locked_until = None
    _revoke_sessions(db, user)
    db.commit()
    _clear_cookie(response)
    response.status_code = 204
    return response


@router.post("/invitations/accept", response_model=LoginOut)
def accept_invitation(body: InvitationAcceptIn, response: Response, db: DB):
    """An invited user sets a password and is signed in (SRS 4.1.1, 4.1.2)."""
    _, user = _consume_token(db, body.token, TokenPurpose.invitation, "invitation_expired")
    user.password_hash = hash_password(body.password)
    return _issue_session(db, response, user)
