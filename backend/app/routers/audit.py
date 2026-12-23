import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import func, select
from sqlalchemy.orm import joinedload

from app.deps import AdminDep, DbDep
from app.errors import invalid
from app.models import AuditEvent
from app.schemas import AuditOut, Page

router = APIRouter(prefix="/audit", tags=["audit"])


@router.get("", response_model=Page[AuditOut])
def list_audit_events(
    _: AdminDep,
    db: DbDep,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 50,
    action: Annotated[str | None, Query(max_length=100)] = None,
    entity_type: Annotated[str | None, Query(max_length=80)] = None,
    entity_id: uuid.UUID | None = None,
    actor_id: uuid.UUID | None = None,
    from_time: Annotated[datetime | None, Query(alias="from")] = None,
    to_time: Annotated[datetime | None, Query(alias="to")] = None,
) -> Page[AuditOut]:
    filters = []
    if action:
        filters.append(AuditEvent.action == action)
    if entity_type:
        filters.append(AuditEvent.entity_type == entity_type)
    if entity_id:
        filters.append(AuditEvent.entity_id == entity_id)
    if actor_id:
        filters.append(AuditEvent.actor_user_id == actor_id)
    if from_time:
        if from_time.tzinfo is None:
            raise invalid("The from timestamp must include a timezone offset.")
        filters.append(AuditEvent.created_at >= from_time.astimezone(UTC))
    if to_time:
        if to_time.tzinfo is None:
            raise invalid("The to timestamp must include a timezone offset.")
        filters.append(AuditEvent.created_at <= to_time.astimezone(UTC))

    total = db.scalar(select(func.count()).select_from(AuditEvent).where(*filters)) or 0
    events = db.scalars(
        select(AuditEvent)
        .where(*filters)
        .options(joinedload(AuditEvent.actor))
        .order_by(AuditEvent.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return Page(
        items=[AuditOut.model_validate(event) for event in events],
        total=total,
        page=page,
        page_size=page_size,
    )
