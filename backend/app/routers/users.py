import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session as DbSession

from app.audit import record_audit
from app.database import utcnow
from app.deps import AdminDep, DbDep
from app.errors import conflict, invalid, not_found
from app.models import Role, User, equipment_managers
from app.models import Session as AuthSession
from app.schemas import Page, PasswordReset, UserCreate, UserOut, UserUpdate
from app.security import hash_password
from app.services import normalize_email

router = APIRouter(prefix="/users", tags=["users"])


def _revoke_sessions(db: DbSession, user_id: uuid.UUID) -> int:
    sessions = db.scalars(
        select(AuthSession).where(
            AuthSession.user_id == user_id,
            AuthSession.revoked_at.is_(None),
        )
    ).all()
    now = utcnow()
    for item in sessions:
        item.revoked_at = now
    return len(sessions)


def _other_active_admin_exists(db: DbSession, user_id: uuid.UUID) -> bool:
    return (
        db.scalar(
            select(User.id)
            .where(
                User.role == Role.ADMIN,
                User.is_active.is_(True),
                User.id != user_id,
            )
            .limit(1)
        )
        is not None
    )


@router.get("", response_model=Page[UserOut])
def list_users(
    _: AdminDep,
    db: DbDep,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
    search: Annotated[str | None, Query(max_length=100)] = None,
    role: Role | None = None,
    is_active: bool | None = None,
) -> Page[UserOut]:
    filters = []
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        filters.append(or_(User.email.ilike(pattern), User.full_name.ilike(pattern)))
    if role is not None:
        filters.append(User.role == role)
    if is_active is not None:
        filters.append(User.is_active.is_(is_active))

    total = db.scalar(select(func.count()).select_from(User).where(*filters)) or 0
    users = db.scalars(
        select(User)
        .where(*filters)
        .order_by(User.full_name, User.email)
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return Page(
        items=[UserOut.model_validate(user) for user in users],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/{user_id}", response_model=UserOut)
def get_user(user_id: uuid.UUID, _: AdminDep, db: DbDep) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise not_found("User")
    return user


@router.post("", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user(payload: UserCreate, auth: AdminDep, db: DbDep) -> User:
    email = normalize_email(str(payload.email))
    if db.scalar(select(User.id).where(User.email == email)) is not None:
        raise conflict("An account with this email already exists.")
    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        role=payload.role,
        password_hash=hash_password(payload.password),
        is_active=True,
    )
    db.add(user)
    db.flush()
    record_audit(
        db,
        actor_id=auth.user.id,
        action="user.created",
        entity_type="user",
        entity_id=user.id,
        details={"email": user.email, "role": user.role.value},
    )
    db.commit()
    return user


@router.patch("/{user_id}", response_model=UserOut)
def update_user(
    user_id: uuid.UUID,
    payload: UserUpdate,
    auth: AdminDep,
    db: DbDep,
) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise not_found("User")

    next_role = payload.role if payload.role is not None else user.role
    next_active = payload.is_active if payload.is_active is not None else user.is_active
    removes_admin = (
        user.role == Role.ADMIN and user.is_active and (next_role != Role.ADMIN or not next_active)
    )
    if removes_admin and not _other_active_admin_exists(db, user.id):
        raise invalid("At least one active administrator account must remain.")
    if user.id == auth.user.id and not next_active:
        raise invalid("You cannot deactivate your own account.")

    role_changed = next_role != user.role
    deactivated = user.is_active and not next_active
    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    user.role = next_role
    user.is_active = next_active
    user.updated_at = utcnow()
    if role_changed and next_role != Role.EQUIPMENT_MANAGER:
        db.execute(delete(equipment_managers).where(equipment_managers.c.user_id == user.id))
    if role_changed or deactivated:
        _revoke_sessions(db, user.id)

    db.flush()
    record_audit(
        db,
        actor_id=auth.user.id,
        action="user.updated",
        entity_type="user",
        entity_id=user.id,
        details={
            "role": user.role.value,
            "is_active": user.is_active,
            "sessions_revoked": role_changed or deactivated,
        },
    )
    db.commit()
    return user


@router.post("/{user_id}/reset-password", response_model=UserOut)
def reset_password(
    user_id: uuid.UUID,
    payload: PasswordReset,
    auth: AdminDep,
    db: DbDep,
) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise not_found("User")
    user.password_hash = hash_password(payload.new_password)
    user.updated_at = utcnow()
    revoked = _revoke_sessions(db, user.id)
    record_audit(
        db,
        actor_id=auth.user.id,
        action="user.password_reset",
        entity_type="user",
        entity_id=user.id,
        details={"sessions_revoked": revoked},
    )
    db.commit()
    return user


@router.post("/{user_id}/revoke-sessions", status_code=status.HTTP_204_NO_CONTENT)
def revoke_user_sessions(user_id: uuid.UUID, auth: AdminDep, db: DbDep) -> None:
    user = db.get(User, user_id)
    if user is None:
        raise not_found("User")
    revoked = _revoke_sessions(db, user.id)
    record_audit(
        db,
        actor_id=auth.user.id,
        action="user.sessions_revoked",
        entity_type="user",
        entity_id=user.id,
        details={"sessions_revoked": revoked},
    )
    db.commit()
