from __future__ import annotations

import math
import uuid
from datetime import UTC, datetime, timedelta
from enum import StrEnum

from fastapi import Request
from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session as DbSession
from sqlalchemy.orm import joinedload, selectinload
from sqlalchemy.sql.elements import ColumnElement

from app.audit import record_audit
from app.config import Settings
from app.database import utcnow
from app.errors import (
    conflict,
    forbidden,
    invalid,
    not_found,
    too_many_requests,
    unauthorized,
)
from app.models import (
    Equipment,
    LoginAttempt,
    MaintenanceWindow,
    Reservation,
    ReservationStatus,
    Role,
    User,
)
from app.models import Session as AuthSession
from app.security import hash_token, new_opaque_token, verify_password

OCCUPYING_STATUSES = (
    ReservationStatus.PENDING,
    ReservationStatus.APPROVED,
    ReservationStatus.CHECKED_OUT,
)


class ReservationAction(StrEnum):
    APPROVE = "approve"
    REJECT = "reject"
    CANCEL = "cancel"
    CHECKOUT = "checkout"
    RETURN = "return"


ACTION_RULES: dict[ReservationAction, tuple[set[ReservationStatus], ReservationStatus]] = {
    ReservationAction.APPROVE: ({ReservationStatus.PENDING}, ReservationStatus.APPROVED),
    ReservationAction.REJECT: ({ReservationStatus.PENDING}, ReservationStatus.REJECTED),
    ReservationAction.CANCEL: (
        {ReservationStatus.PENDING, ReservationStatus.APPROVED},
        ReservationStatus.CANCELLED,
    ),
    ReservationAction.CHECKOUT: ({ReservationStatus.APPROVED}, ReservationStatus.CHECKED_OUT),
    ReservationAction.RETURN: ({ReservationStatus.CHECKED_OUT}, ReservationStatus.RETURNED),
}


def normalize_email(email: str) -> str:
    return email.strip().lower()


def as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        raise invalid("All timestamps must include a timezone offset.")
    return value.astimezone(UTC)


def can_manage_equipment(user: User, equipment: Equipment) -> bool:
    if user.role == Role.ADMIN:
        return True
    if user.role != Role.EQUIPMENT_MANAGER:
        return False
    return any(manager.id == user.id for manager in equipment.managers)


def require_can_manage_equipment(user: User, equipment: Equipment) -> None:
    if not can_manage_equipment(user, equipment):
        raise forbidden("Only an assigned equipment manager or an administrator can do this.")


def lock_equipment(db: DbSession, equipment_id: uuid.UUID) -> Equipment:
    equipment = db.scalar(
        select(Equipment)
        .where(Equipment.id == equipment_id)
        .with_for_update()
        .options(selectinload(Equipment.managers))
    )
    if equipment is None:
        raise not_found("Equipment")
    return equipment


def create_session(
    db: DbSession,
    *,
    user: User,
    request: Request,
    settings: Settings,
    now: datetime | None = None,
) -> tuple[str, str, AuthSession]:
    current_time = now or utcnow()
    session_token = new_opaque_token()
    csrf_token = new_opaque_token()
    auth_session = AuthSession(
        user_id=user.id,
        token_hash=hash_token(session_token),
        csrf_token_hash=hash_token(csrf_token),
        expires_at=current_time + timedelta(hours=settings.session_ttl_hours),
        last_seen_at=current_time,
        created_at=current_time,
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent", "")[:512] or None,
    )
    db.add(auth_session)
    db.flush()
    return session_token, csrf_token, auth_session


def _lockout_seconds(
    db: DbSession,
    *,
    email: str,
    settings: Settings,
    now: datetime,
) -> int:
    attempts = list(
        db.scalars(
            select(LoginAttempt)
            .where(LoginAttempt.email == email)
            .order_by(LoginAttempt.created_at.desc(), LoginAttempt.id.desc())
            .limit(settings.login_max_failures)
        ).all()
    )
    if len(attempts) < settings.login_max_failures:
        return 0

    newest = attempts[0].created_at
    oldest = attempts[-1].created_at
    if newest - oldest > timedelta(minutes=settings.login_failure_window_minutes):
        return 0

    remaining = newest + timedelta(minutes=settings.login_lockout_minutes) - now
    if remaining <= timedelta(0):
        return 0
    return math.ceil(remaining.total_seconds())


def authenticate(
    db: DbSession,
    email: str,
    password: str,
    settings: Settings,
    *,
    now: datetime | None = None,
) -> User:
    normalized_email = normalize_email(email)
    current_time = now or utcnow()
    lockout_seconds = _lockout_seconds(
        db,
        email=normalized_email,
        settings=settings,
        now=current_time,
    )
    if lockout_seconds:
        raise too_many_requests(
            "Too many failed sign-in attempts. Try again later.",
            retry_after_seconds=lockout_seconds,
        )

    user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None or not user.is_active or not verify_password(password, user.password_hash):
        db.add(LoginAttempt(email=normalized_email, created_at=current_time))
        db.flush()
        lockout_seconds = _lockout_seconds(
            db,
            email=normalized_email,
            settings=settings,
            now=current_time,
        )
        db.commit()
        if lockout_seconds:
            raise too_many_requests(
                "Too many failed sign-in attempts. Try again later.",
                retry_after_seconds=lockout_seconds,
            )
        raise unauthorized("The email or password is incorrect.")

    db.execute(delete(LoginAttempt).where(LoginAttempt.email == normalized_email))
    return user


def _check_reservation_conflict(
    db: DbSession,
    *,
    equipment_id: uuid.UUID,
    starts_at: datetime,
    ends_at: datetime,
    exclude_reservation_id: uuid.UUID | None = None,
) -> None:
    statement = select(Reservation.id).where(
        Reservation.equipment_id == equipment_id,
        Reservation.status.in_(OCCUPYING_STATUSES),
        Reservation.starts_at < ends_at,
        Reservation.ends_at > starts_at,
    )
    if exclude_reservation_id is not None:
        statement = statement.where(Reservation.id != exclude_reservation_id)
    if db.scalar(statement.limit(1)) is not None:
        raise conflict("An active reservation already occupies part of this time interval.")


def _check_maintenance_conflict(
    db: DbSession,
    *,
    equipment_id: uuid.UUID,
    starts_at: datetime,
    ends_at: datetime,
    exclude_window_id: uuid.UUID | None = None,
) -> None:
    statement = select(MaintenanceWindow.id).where(
        MaintenanceWindow.equipment_id == equipment_id,
        MaintenanceWindow.starts_at < ends_at,
        MaintenanceWindow.ends_at > starts_at,
    )
    if exclude_window_id is not None:
        statement = statement.where(MaintenanceWindow.id != exclude_window_id)
    if db.scalar(statement.limit(1)) is not None:
        raise conflict("A maintenance window occupies part of this time interval.")


def create_reservation(
    db: DbSession,
    *,
    actor: User,
    equipment_id: uuid.UUID,
    starts_at: datetime,
    ends_at: datetime,
    purpose: str,
    now: datetime | None = None,
) -> Reservation:
    start = as_utc(starts_at)
    end = as_utc(ends_at)
    current_time = as_utc(now or utcnow())
    if start >= end:
        raise invalid("The end time must be later than the start time.")

    # PostgreSQL row locks are the serialization point for every reservation write.
    equipment = lock_equipment(db, equipment_id)
    if not equipment.is_active:
        raise conflict("This equipment is archived and cannot be reserved.")

    if start < current_time - timedelta(minutes=5):
        raise invalid("Reservations cannot start in the past.")
    duration = end - start
    if duration > timedelta(hours=equipment.max_loan_hours):
        raise invalid(
            f"This equipment may be reserved for at most {equipment.max_loan_hours} hours."
        )
    horizon_end = current_time + timedelta(days=equipment.booking_horizon_days)
    if end > horizon_end:
        raise invalid(
            f"Reservations must end within {equipment.booking_horizon_days} days from now."
        )

    _check_reservation_conflict(
        db,
        equipment_id=equipment.id,
        starts_at=start,
        ends_at=end,
    )
    _check_maintenance_conflict(
        db,
        equipment_id=equipment.id,
        starts_at=start,
        ends_at=end,
    )

    reservation = Reservation(
        equipment_id=equipment.id,
        requester_id=actor.id,
        purpose=purpose.strip(),
        starts_at=start,
        ends_at=end,
        status=ReservationStatus.PENDING,
        created_at=current_time,
        updated_at=current_time,
    )
    db.add(reservation)
    db.flush()
    record_audit(
        db,
        actor_id=actor.id,
        action="reservation.created",
        entity_type="reservation",
        entity_id=reservation.id,
        details={
            "equipment_id": equipment.id,
            "starts_at": start,
            "ends_at": end,
            "status": reservation.status.value,
        },
    )
    return reservation


def transition_reservation(
    db: DbSession,
    *,
    actor: User,
    reservation_id: uuid.UUID,
    action: ReservationAction,
    note: str | None = None,
    now: datetime | None = None,
) -> Reservation:
    equipment_id = db.scalar(
        select(Reservation.equipment_id).where(Reservation.id == reservation_id)
    )
    if equipment_id is None:
        raise not_found("Reservation")

    equipment = lock_equipment(db, equipment_id)
    reservation = db.scalar(
        select(Reservation)
        .where(Reservation.id == reservation_id)
        .with_for_update()
        .options(
            joinedload(Reservation.equipment),
            joinedload(Reservation.requester),
            joinedload(Reservation.reviewer),
            joinedload(Reservation.checked_out_by),
            joinedload(Reservation.returned_by),
        )
    )
    if reservation is None:
        raise not_found("Reservation")

    may_manage = can_manage_equipment(actor, equipment)
    is_requester = reservation.requester_id == actor.id
    if action == ReservationAction.CANCEL:
        if not is_requester and not may_manage:
            raise forbidden(
                "Only the requester or an equipment manager can cancel this reservation."
            )
    elif not may_manage:
        raise forbidden("Only an assigned equipment manager or an administrator can do this.")

    allowed_from, target = ACTION_RULES[action]
    previous = reservation.status
    if previous not in allowed_from:
        raise conflict(f"Cannot {action.value} a reservation in {previous.value} state.")

    current_time = as_utc(now or utcnow())
    reservation.status = target
    reservation.updated_at = current_time
    cleaned_note = note.strip() if note and note.strip() else None

    if action in {ReservationAction.APPROVE, ReservationAction.REJECT}:
        reservation.reviewed_by_id = actor.id
        reservation.reviewed_at = current_time
        reservation.review_note = cleaned_note
    elif action == ReservationAction.CHECKOUT:
        reservation.checked_out_by_id = actor.id
        reservation.checked_out_at = current_time
    elif action == ReservationAction.RETURN:
        reservation.returned_by_id = actor.id
        reservation.returned_at = current_time

    db.flush()
    record_audit(
        db,
        actor_id=actor.id,
        action=f"reservation.{action.value}",
        entity_type="reservation",
        entity_id=reservation.id,
        details={
            "from": previous.value,
            "to": target.value,
            "equipment_id": equipment.id,
            "note": cleaned_note,
        },
    )
    return reservation


def create_maintenance(
    db: DbSession,
    *,
    actor: User,
    equipment_id: uuid.UUID,
    starts_at: datetime,
    ends_at: datetime,
    reason: str,
) -> MaintenanceWindow:
    start = as_utc(starts_at)
    end = as_utc(ends_at)
    if start >= end:
        raise invalid("The end time must be later than the start time.")

    equipment = lock_equipment(db, equipment_id)
    require_can_manage_equipment(actor, equipment)
    _check_reservation_conflict(
        db,
        equipment_id=equipment.id,
        starts_at=start,
        ends_at=end,
    )
    _check_maintenance_conflict(
        db,
        equipment_id=equipment.id,
        starts_at=start,
        ends_at=end,
    )

    window = MaintenanceWindow(
        equipment_id=equipment.id,
        reason=reason.strip(),
        starts_at=start,
        ends_at=end,
        created_by_id=actor.id,
        created_at=utcnow(),
        updated_at=utcnow(),
    )
    db.add(window)
    db.flush()
    record_audit(
        db,
        actor_id=actor.id,
        action="maintenance.created",
        entity_type="maintenance_window",
        entity_id=window.id,
        details={"equipment_id": equipment.id, "starts_at": start, "ends_at": end},
    )
    return window


def update_maintenance(
    db: DbSession,
    *,
    actor: User,
    window_id: uuid.UUID,
    reason: str | None,
    starts_at: datetime | None,
    ends_at: datetime | None,
) -> MaintenanceWindow:
    equipment_id = db.scalar(
        select(MaintenanceWindow.equipment_id).where(MaintenanceWindow.id == window_id)
    )
    if equipment_id is None:
        raise not_found("Maintenance window")
    equipment = lock_equipment(db, equipment_id)
    require_can_manage_equipment(actor, equipment)

    window = db.scalar(
        select(MaintenanceWindow)
        .where(MaintenanceWindow.id == window_id)
        .with_for_update()
        .options(joinedload(MaintenanceWindow.equipment), joinedload(MaintenanceWindow.created_by))
    )
    if window is None:
        raise not_found("Maintenance window")

    new_start = as_utc(starts_at) if starts_at is not None else window.starts_at
    new_end = as_utc(ends_at) if ends_at is not None else window.ends_at
    if new_start >= new_end:
        raise invalid("The end time must be later than the start time.")

    _check_reservation_conflict(
        db,
        equipment_id=equipment.id,
        starts_at=new_start,
        ends_at=new_end,
    )
    _check_maintenance_conflict(
        db,
        equipment_id=equipment.id,
        starts_at=new_start,
        ends_at=new_end,
        exclude_window_id=window.id,
    )

    window.starts_at = new_start
    window.ends_at = new_end
    if reason is not None:
        window.reason = reason.strip()
    window.updated_at = utcnow()
    db.flush()
    record_audit(
        db,
        actor_id=actor.id,
        action="maintenance.updated",
        entity_type="maintenance_window",
        entity_id=window.id,
        details={"equipment_id": equipment.id, "starts_at": new_start, "ends_at": new_end},
    )
    return window


def delete_maintenance(db: DbSession, *, actor: User, window_id: uuid.UUID) -> None:
    equipment_id = db.scalar(
        select(MaintenanceWindow.equipment_id).where(MaintenanceWindow.id == window_id)
    )
    if equipment_id is None:
        raise not_found("Maintenance window")
    equipment = lock_equipment(db, equipment_id)
    require_can_manage_equipment(actor, equipment)
    window = db.scalar(
        select(MaintenanceWindow).where(MaintenanceWindow.id == window_id).with_for_update()
    )
    if window is None:
        raise not_found("Maintenance window")
    record_audit(
        db,
        actor_id=actor.id,
        action="maintenance.deleted",
        entity_type="maintenance_window",
        entity_id=window.id,
        details={"equipment_id": equipment.id},
    )
    db.delete(window)
    db.flush()


def get_availability(
    db: DbSession,
    *,
    equipment_id: uuid.UUID,
    starts_at: datetime,
    ends_at: datetime,
) -> tuple[bool, bool]:
    start = as_utc(starts_at)
    end = as_utc(ends_at)
    if start >= end:
        raise invalid("The end time must be later than the start time.")
    if db.get(Equipment, equipment_id) is None:
        raise not_found("Equipment")

    reservation_conflict = (
        db.scalar(
            select(Reservation.id)
            .where(
                Reservation.equipment_id == equipment_id,
                Reservation.status.in_(OCCUPYING_STATUSES),
                Reservation.starts_at < end,
                Reservation.ends_at > start,
            )
            .limit(1)
        )
        is not None
    )
    maintenance_conflict = (
        db.scalar(
            select(MaintenanceWindow.id)
            .where(
                MaintenanceWindow.equipment_id == equipment_id,
                MaintenanceWindow.starts_at < end,
                MaintenanceWindow.ends_at > start,
            )
            .limit(1)
        )
        is not None
    )
    return reservation_conflict, maintenance_conflict


def reservation_search_clause(search: str) -> ColumnElement[bool]:
    pattern = f"%{search.strip()}%"
    return or_(
        Reservation.purpose.ilike(pattern),
        Equipment.name.ilike(pattern),
        Equipment.asset_tag.ilike(pattern),
    )
