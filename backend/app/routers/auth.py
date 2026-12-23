from fastapi import APIRouter, Request, Response, status
from sqlalchemy import select

from app.audit import record_audit
from app.config import Settings
from app.database import utcnow
from app.deps import AuthDep, DbDep, SettingsDep, validate_origin
from app.models import Session as AuthSession
from app.models import User
from app.schemas import LoginRequest, SessionOut, UserOut
from app.services import authenticate, create_session

router = APIRouter(prefix="/auth", tags=["auth"])


def _set_session_cookies(
    response: Response,
    *,
    settings: Settings,
    session_token: str,
    csrf_token: str,
) -> None:
    max_age = settings.session_ttl_hours * 3600
    response.set_cookie(
        key=settings.session_cookie_name,
        value=session_token,
        max_age=max_age,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )
    response.set_cookie(
        key=settings.csrf_cookie_name,
        value=csrf_token,
        max_age=max_age,
        httponly=False,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


@router.post("/login", response_model=UserOut)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: DbDep,
    settings: SettingsDep,
) -> User:
    validate_origin(request, settings)
    user = authenticate(db, str(payload.email), payload.password, settings)
    session_token, csrf_token, _ = create_session(
        db,
        user=user,
        request=request,
        settings=settings,
    )
    record_audit(
        db,
        actor_id=user.id,
        action="auth.login",
        entity_type="session",
        entity_id=None,
        details={"email": user.email},
    )
    db.commit()
    _set_session_cookies(
        response,
        settings=settings,
        session_token=session_token,
        csrf_token=csrf_token,
    )
    return user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(auth: AuthDep, response: Response, db: DbDep, settings: SettingsDep) -> Response:
    auth.session.revoked_at = utcnow()
    record_audit(
        db,
        actor_id=auth.user.id,
        action="auth.logout",
        entity_type="session",
        entity_id=auth.session.id,
        details={},
    )
    db.commit()
    response.delete_cookie(settings.session_cookie_name, path="/")
    response.delete_cookie(settings.csrf_cookie_name, path="/")
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.get("/me", response_model=UserOut)
def me(auth: AuthDep) -> User:
    return auth.user


@router.get("/sessions", response_model=list[SessionOut])
def list_my_sessions(auth: AuthDep, db: DbDep) -> list[SessionOut]:
    sessions = db.scalars(
        select(AuthSession)
        .where(AuthSession.user_id == auth.user.id)
        .order_by(AuthSession.created_at.desc())
        .limit(20)
    ).all()
    return [
        SessionOut(
            id=item.id,
            created_at=item.created_at,
            expires_at=item.expires_at,
            revoked_at=item.revoked_at,
            is_current=item.id == auth.session.id,
            ip_address=item.ip_address,
        )
        for item in sessions
    ]
