from fastapi import APIRouter
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.deps import DbDep
from app.errors import service_unavailable
from app.schemas import HealthOut

router = APIRouter(prefix="/health", tags=["health"])


@router.get("/live", response_model=HealthOut)
def live() -> HealthOut:
    return HealthOut(status="ok")


@router.get("/ready", response_model=HealthOut)
def ready(db: DbDep) -> HealthOut:
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        raise service_unavailable("The database is unavailable.") from exc
    return HealthOut(status="ok")
