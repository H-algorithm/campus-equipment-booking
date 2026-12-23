from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session as DbSession
from sqlalchemy.orm import joinedload

from app.config import Settings
from app.database import get_db, utcnow
from app.errors import forbidden, unauthorized
from app.models import Role, User
from app.models import Session as AuthSession
from app.security import constant_time_equal, hash_token, is_expired

DbDep = Annotated[DbSession, Depends(get_db)]


def get_request_settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


SettingsDep = Annotated[Settings, Depends(get_request_settings)]


@dataclass(slots=True)
class AuthContext:
    user: User
    session: AuthSession


def _validate_csrf(request: Request, settings: Settings, auth_session: AuthSession) -> None:
    if request.method.upper() in {"GET", "HEAD", "OPTIONS"}:
        return

    validate_origin(request, settings)

    header_token = request.headers.get("x-csrf-token")
    cookie_token = request.cookies.get(settings.csrf_cookie_name)
    if not header_token or not cookie_token or not constant_time_equal(header_token, cookie_token):
        raise forbidden("The CSRF token is missing or does not match.")
    if not constant_time_equal(hash_token(header_token), auth_session.csrf_token_hash):
        raise forbidden("The CSRF token is not valid for this session.")


def validate_origin(request: Request, settings: Settings) -> None:
    origin = request.headers.get("origin")
    if not origin or origin.rstrip("/") not in settings.allowed_origin_list:
        raise forbidden("The request origin is not allowed.")


def get_auth_context(
    request: Request,
    db: DbDep,
    settings: SettingsDep,
) -> AuthContext:
    raw_token = request.cookies.get(settings.session_cookie_name)
    if not raw_token:
        raise unauthorized()

    auth_session = db.scalar(
        select(AuthSession)
        .where(AuthSession.token_hash == hash_token(raw_token))
        .options(joinedload(AuthSession.user))
    )
    if auth_session is None:
        raise unauthorized("The session is not valid.")
    if auth_session.revoked_at is not None or is_expired(auth_session.expires_at, utcnow()):
        raise unauthorized("The session has expired or was revoked.")
    if not auth_session.user.is_active:
        raise unauthorized("This account is inactive.")

    _validate_csrf(request, settings, auth_session)
    return AuthContext(user=auth_session.user, session=auth_session)


AuthDep = Annotated[AuthContext, Depends(get_auth_context)]


def require_roles(*roles: Role) -> Callable[[AuthContext], AuthContext]:
    def dependency(auth: AuthDep) -> AuthContext:
        if auth.user.role not in roles:
            raise forbidden()
        return auth

    return dependency


AdminDep = Annotated[AuthContext, Depends(require_roles(Role.ADMIN))]
ManagerDep = Annotated[
    AuthContext,
    Depends(require_roles(Role.EQUIPMENT_MANAGER, Role.ADMIN)),
]
