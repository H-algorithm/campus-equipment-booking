import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status
from pydantic import AwareDatetime
from sqlalchemy import func, or_, select
from sqlalchemy.orm import selectinload
from sqlalchemy.sql import Select
from sqlalchemy.sql.elements import ColumnElement

from app.audit import record_audit
from app.database import utcnow
from app.deps import AdminDep, AuthDep, DbDep
from app.errors import conflict, invalid, not_found
from app.models import Equipment, Role, User
from app.schemas import (
    AvailabilityOut,
    EquipmentCreate,
    EquipmentOut,
    EquipmentUpdate,
    ManagerAssignment,
)
from app.services import get_availability

router = APIRouter(prefix="/equipment", tags=["equipment"])


def _equipment_statement() -> Select[Equipment]:
    return select(Equipment).options(selectinload(Equipment.managers))


def _get_equipment(db: DbDep, equipment_id: uuid.UUID) -> Equipment:
    equipment = db.scalar(_equipment_statement().where(Equipment.id == equipment_id))
    if equipment is None:
        raise not_found("Equipment")
    return equipment


@router.get("", response_model=list[EquipmentOut])
def list_equipment(
    _: AuthDep,
    db: DbDep,
    include_archived: bool = False,
    search: Annotated[str | None, Query(max_length=100)] = None,
    category: Annotated[str | None, Query(max_length=80)] = None,
) -> list[Equipment]:
    filters: list[ColumnElement[bool]] = []
    if not include_archived:
        filters.append(Equipment.is_active.is_(True))
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        filters.append(
            or_(
                Equipment.name.ilike(pattern),
                Equipment.asset_tag.ilike(pattern),
                Equipment.location.ilike(pattern),
                Equipment.description.ilike(pattern),
            )
        )
    if category and category.strip():
        filters.append(Equipment.category == category.strip())
    return list(
        db.scalars(
            _equipment_statement().where(*filters).order_by(Equipment.name, Equipment.asset_tag)
        ).all()
    )


@router.get("/{equipment_id}", response_model=EquipmentOut)
def get_equipment(equipment_id: uuid.UUID, _: AuthDep, db: DbDep) -> Equipment:
    return _get_equipment(db, equipment_id)


@router.post("", response_model=EquipmentOut, status_code=status.HTTP_201_CREATED)
def create_equipment(payload: EquipmentCreate, auth: AdminDep, db: DbDep) -> Equipment:
    tag = payload.asset_tag.strip()
    if (
        db.scalar(select(Equipment.id).where(func.lower(Equipment.asset_tag) == tag.lower()))
        is not None
    ):
        raise conflict("An equipment item with this asset tag already exists.")
    equipment = Equipment(
        name=payload.name.strip(),
        asset_tag=tag,
        category=payload.category.strip(),
        description=payload.description.strip(),
        location=payload.location.strip(),
        max_loan_hours=payload.max_loan_hours,
        booking_horizon_days=payload.booking_horizon_days,
        is_active=True,
    )
    db.add(equipment)
    db.flush()
    record_audit(
        db,
        actor_id=auth.user.id,
        action="equipment.created",
        entity_type="equipment",
        entity_id=equipment.id,
        details={"asset_tag": equipment.asset_tag, "name": equipment.name},
    )
    db.commit()
    return _get_equipment(db, equipment.id)


@router.patch("/{equipment_id}", response_model=EquipmentOut)
def update_equipment(
    equipment_id: uuid.UUID,
    payload: EquipmentUpdate,
    auth: AdminDep,
    db: DbDep,
) -> Equipment:
    equipment = _get_equipment(db, equipment_id)
    changes = payload.model_dump(exclude_unset=True)
    if "asset_tag" in changes:
        tag = str(changes["asset_tag"]).strip()
        duplicate = db.scalar(
            select(Equipment.id).where(
                func.lower(Equipment.asset_tag) == tag.lower(),
                Equipment.id != equipment.id,
            )
        )
        if duplicate is not None:
            raise conflict("An equipment item with this asset tag already exists.")
        changes["asset_tag"] = tag
    for field, value in changes.items():
        if isinstance(value, str):
            value = value.strip()
        setattr(equipment, field, value)
    equipment.updated_at = utcnow()
    db.flush()
    record_audit(
        db,
        actor_id=auth.user.id,
        action="equipment.updated",
        entity_type="equipment",
        entity_id=equipment.id,
        details={"fields": sorted(changes.keys())},
    )
    db.commit()
    return _get_equipment(db, equipment.id)


@router.delete("/{equipment_id}", response_model=EquipmentOut)
def archive_equipment(equipment_id: uuid.UUID, auth: AdminDep, db: DbDep) -> Equipment:
    equipment = _get_equipment(db, equipment_id)
    if not equipment.is_active:
        return equipment
    equipment.is_active = False
    equipment.updated_at = utcnow()
    record_audit(
        db,
        actor_id=auth.user.id,
        action="equipment.archived",
        entity_type="equipment",
        entity_id=equipment.id,
        details={},
    )
    db.commit()
    return equipment


@router.put("/{equipment_id}/managers", response_model=EquipmentOut)
def assign_managers(
    equipment_id: uuid.UUID,
    payload: ManagerAssignment,
    auth: AdminDep,
    db: DbDep,
) -> Equipment:
    equipment = _get_equipment(db, equipment_id)
    unique_ids = set(payload.user_ids)
    users = (
        list(db.scalars(select(User).where(User.id.in_(unique_ids))).all()) if unique_ids else []
    )
    if len(users) != len(unique_ids):
        raise invalid("One or more selected managers do not exist.")
    if any(user.role != Role.EQUIPMENT_MANAGER or not user.is_active for user in users):
        raise invalid("Only active equipment-manager accounts can be assigned.")
    equipment.managers = users
    equipment.updated_at = utcnow()
    record_audit(
        db,
        actor_id=auth.user.id,
        action="equipment.managers_assigned",
        entity_type="equipment",
        entity_id=equipment.id,
        details={"manager_ids": [user.id for user in users]},
    )
    db.commit()
    return _get_equipment(db, equipment.id)


@router.get("/{equipment_id}/availability", response_model=AvailabilityOut)
def check_availability(
    equipment_id: uuid.UUID,
    _: AuthDep,
    db: DbDep,
    starts_at: Annotated[AwareDatetime, Query()],
    ends_at: Annotated[AwareDatetime, Query()],
) -> AvailabilityOut:
    reservation_conflict, maintenance_conflict = get_availability(
        db,
        equipment_id=equipment_id,
        starts_at=starts_at,
        ends_at=ends_at,
    )
    return AvailabilityOut(
        available=not reservation_conflict and not maintenance_conflict,
        reservation_conflict=reservation_conflict,
        maintenance_conflict=maintenance_conflict,
    )
