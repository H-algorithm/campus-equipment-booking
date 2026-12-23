import uuid
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Query, status
from sqlalchemy import select
from sqlalchemy.orm import joinedload

from app.deps import AuthDep, DbDep, ManagerDep
from app.errors import invalid, not_found
from app.models import MaintenanceWindow
from app.schemas import MaintenanceCreate, MaintenanceOut, MaintenanceUpdate
from app.services import create_maintenance, delete_maintenance, update_maintenance

router = APIRouter(prefix="/maintenance", tags=["maintenance"])


def _options() -> tuple[Any, ...]:
    return (
        joinedload(MaintenanceWindow.equipment),
        joinedload(MaintenanceWindow.created_by),
    )


def _get_window(db: DbDep, window_id: uuid.UUID) -> MaintenanceWindow:
    window = db.scalar(
        select(MaintenanceWindow).where(MaintenanceWindow.id == window_id).options(*_options())
    )
    if window is None:
        raise not_found("Maintenance window")
    return window


@router.get("", response_model=list[MaintenanceOut])
def list_maintenance(
    _: AuthDep,
    db: DbDep,
    equipment_id: uuid.UUID | None = None,
    from_time: Annotated[datetime | None, Query(alias="from")] = None,
    to_time: Annotated[datetime | None, Query(alias="to")] = None,
) -> list[MaintenanceWindow]:
    filters = []
    if equipment_id is not None:
        filters.append(MaintenanceWindow.equipment_id == equipment_id)
    if from_time is not None:
        if from_time.tzinfo is None:
            raise invalid("The from timestamp must include a timezone offset.")
        filters.append(MaintenanceWindow.ends_at > from_time.astimezone(UTC))
    if to_time is not None:
        if to_time.tzinfo is None:
            raise invalid("The to timestamp must include a timezone offset.")
        filters.append(MaintenanceWindow.starts_at < to_time.astimezone(UTC))
    return list(
        db.scalars(
            select(MaintenanceWindow)
            .where(*filters)
            .options(*_options())
            .order_by(MaintenanceWindow.starts_at)
        ).all()
    )


@router.post("", response_model=MaintenanceOut, status_code=status.HTTP_201_CREATED)
def create_maintenance_window(
    payload: MaintenanceCreate,
    auth: ManagerDep,
    db: DbDep,
) -> MaintenanceWindow:
    window = create_maintenance(
        db,
        actor=auth.user,
        equipment_id=payload.equipment_id,
        starts_at=payload.starts_at,
        ends_at=payload.ends_at,
        reason=payload.reason,
    )
    window_id = window.id
    db.commit()
    return _get_window(db, window_id)


@router.patch("/{window_id}", response_model=MaintenanceOut)
def edit_maintenance_window(
    window_id: uuid.UUID,
    payload: MaintenanceUpdate,
    auth: ManagerDep,
    db: DbDep,
) -> MaintenanceWindow:
    update_maintenance(
        db,
        actor=auth.user,
        window_id=window_id,
        reason=payload.reason,
        starts_at=payload.starts_at,
        ends_at=payload.ends_at,
    )
    db.commit()
    return _get_window(db, window_id)


@router.delete("/{window_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_maintenance_window(window_id: uuid.UUID, auth: ManagerDep, db: DbDep) -> None:
    delete_maintenance(db, actor=auth.user, window_id=window_id)
    db.commit()
