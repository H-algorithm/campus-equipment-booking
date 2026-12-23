from fastapi import APIRouter
from sqlalchemy import text

from app.deps import DbDep
from app.schemas import HealthOut

router = APIRouter(prefix="/health", tags=["health"])


@router.get("/live", response_model=HealthOut)
def live() -> HealthOut:
    return HealthOut(status="ok")


@router.get("/ready", response_model=HealthOut)
def ready(db: DbDep) -> HealthOut:
    db.execute(text("SELECT 1"))
    return HealthOut(status="ok")
