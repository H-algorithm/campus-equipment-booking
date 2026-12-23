import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import joinedload

from app.deps import AuthDep, DbDep, ManagerDep
from app.errors import forbidden, not_found
from app.models import Equipment, Reservation, ReservationStatus, Role
from app.schemas import Page, ReservationCreate, ReservationOut, TransitionRequest
from app.services import (
    ReservationAction,
    can_manage_equipment,
    create_reservation,
    transition_reservation,
)

router = APIRouter(prefix="/reservations", tags=["reservations"])


def _reservation_options() -> tuple[Any, ...]:
    return (
        joinedload(Reservation.equipment),
        joinedload(Reservation.requester),
        joinedload(Reservation.reviewer),
        joinedload(Reservation.checked_out_by),
        joinedload(Reservation.returned_by),
    )


def _get_reservation(db: DbDep, reservation_id: uuid.UUID) -> Reservation:
    reservation = db.scalar(
        select(Reservation).where(Reservation.id == reservation_id).options(*_reservation_options())
    )
    if reservation is None:
        raise not_found("Reservation")
    return reservation


@router.post("", response_model=ReservationOut, status_code=status.HTTP_201_CREATED)
def request_reservation(
    payload: ReservationCreate,
    auth: AuthDep,
    db: DbDep,
) -> Reservation:
    reservation = create_reservation(
        db,
        actor=auth.user,
        equipment_id=payload.equipment_id,
        starts_at=payload.starts_at,
        ends_at=payload.ends_at,
        purpose=payload.purpose,
    )
    reservation_id = reservation.id
    db.commit()
    return _get_reservation(db, reservation_id)


@router.get("/mine", response_model=Page[ReservationOut])
def list_my_reservations(
    auth: AuthDep,
    db: DbDep,
    status_filter: Annotated[list[ReservationStatus] | None, Query(alias="status")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 50,
) -> Page[ReservationOut]:
    filters = [Reservation.requester_id == auth.user.id]
    if status_filter:
        filters.append(Reservation.status.in_(status_filter))
    total = db.scalar(select(func.count()).select_from(Reservation).where(*filters)) or 0
    items = db.scalars(
        select(Reservation)
        .where(*filters)
        .options(*_reservation_options())
        .order_by(Reservation.starts_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return Page(
        items=[ReservationOut.model_validate(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/manage", response_model=Page[ReservationOut])
def list_managed_reservations(
    auth: ManagerDep,
    db: DbDep,
    status_filter: Annotated[list[ReservationStatus] | None, Query(alias="status")] = None,
    equipment_id: uuid.UUID | None = None,
    search: Annotated[str | None, Query(max_length=100)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 50,
) -> Page[ReservationOut]:
    filters = []
    if auth.user.role != Role.ADMIN:
        filters.append(Equipment.managers.any(id=auth.user.id))
    if status_filter:
        filters.append(Reservation.status.in_(status_filter))
    if equipment_id is not None:
        filters.append(Reservation.equipment_id == equipment_id)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        filters.append(
            or_(
                Reservation.purpose.ilike(pattern),
                Equipment.name.ilike(pattern),
                Equipment.asset_tag.ilike(pattern),
            )
        )

    base = select(Reservation).join(Reservation.equipment).where(*filters)
    total = db.scalar(select(func.count()).select_from(base.order_by(None).subquery())) or 0
    items = db.scalars(
        base.options(*_reservation_options())
        .order_by(
            Reservation.status,
            Reservation.starts_at,
            Reservation.created_at,
        )
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return Page(
        items=[ReservationOut.model_validate(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/{reservation_id}", response_model=ReservationOut)
def get_reservation(reservation_id: uuid.UUID, auth: AuthDep, db: DbDep) -> Reservation:
    reservation = _get_reservation(db, reservation_id)
    equipment = db.get(Equipment, reservation.equipment_id)
    if equipment is None:
        raise not_found("Equipment")
    if reservation.requester_id != auth.user.id and not can_manage_equipment(auth.user, equipment):
        raise forbidden(
            "You can only view your own reservations or those for equipment you manage."
        )
    return reservation


def _transition(
    *,
    reservation_id: uuid.UUID,
    action: ReservationAction,
    payload: TransitionRequest | None,
    auth: AuthDep | ManagerDep,
    db: DbDep,
) -> Reservation:
    transition_reservation(
        db,
        actor=auth.user,
        reservation_id=reservation_id,
        action=action,
        note=payload.note if payload else None,
    )
    db.commit()
    return _get_reservation(db, reservation_id)


@router.post("/{reservation_id}/approve", response_model=ReservationOut)
def approve_reservation(
    reservation_id: uuid.UUID,
    auth: ManagerDep,
    db: DbDep,
    payload: TransitionRequest | None = None,
) -> Reservation:
    return _transition(
        reservation_id=reservation_id,
        action=ReservationAction.APPROVE,
        payload=payload,
        auth=auth,
        db=db,
    )


@router.post("/{reservation_id}/reject", response_model=ReservationOut)
def reject_reservation(
    reservation_id: uuid.UUID,
    auth: ManagerDep,
    db: DbDep,
    payload: TransitionRequest | None = None,
) -> Reservation:
    return _transition(
        reservation_id=reservation_id,
        action=ReservationAction.REJECT,
        payload=payload,
        auth=auth,
        db=db,
    )


@router.post("/{reservation_id}/cancel", response_model=ReservationOut)
def cancel_reservation(
    reservation_id: uuid.UUID,
    auth: AuthDep,
    db: DbDep,
    payload: TransitionRequest | None = None,
) -> Reservation:
    return _transition(
        reservation_id=reservation_id,
        action=ReservationAction.CANCEL,
        payload=payload,
        auth=auth,
        db=db,
    )


@router.post("/{reservation_id}/checkout", response_model=ReservationOut)
def checkout_reservation(
    reservation_id: uuid.UUID,
    auth: ManagerDep,
    db: DbDep,
    payload: TransitionRequest | None = None,
) -> Reservation:
    return _transition(
        reservation_id=reservation_id,
        action=ReservationAction.CHECKOUT,
        payload=payload,
        auth=auth,
        db=db,
    )


@router.post("/{reservation_id}/return", response_model=ReservationOut)
def return_reservation(
    reservation_id: uuid.UUID,
    auth: ManagerDep,
    db: DbDep,
    payload: TransitionRequest | None = None,
) -> Reservation:
    return _transition(
        reservation_id=reservation_id,
        action=ReservationAction.RETURN,
        payload=payload,
        auth=auth,
        db=db,
    )
