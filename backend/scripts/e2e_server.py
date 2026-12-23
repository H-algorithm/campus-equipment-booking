from __future__ import annotations

from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn

from app.config import Settings
from app.database import Base, build_engine, build_session_factory
from app.main import create_app
from app.models import Equipment, Role, User
from app.security import hash_password

E2E_PASSWORD = "SyntheticE2E!Password123"
MEMBER_EMAIL = "synthetic-member@example.edu"
MANAGER_EMAIL = "synthetic-manager@example.edu"
ADMIN_EMAIL = "synthetic-admin@example.edu"
EQUIPMENT_NAME = "合成测试投影仪"
ASSET_TAG = "SYNTH-E2E-PROJ-001"


def seed_database(database_url: str) -> None:
    """Create data that is explicitly synthetic and intended only for browser tests."""
    engine = build_engine(database_url)
    Base.metadata.create_all(engine)
    session_factory = build_session_factory(engine)
    try:
        with session_factory() as db:
            member = User(
                email=MEMBER_EMAIL,
                full_name="合成测试普通成员",
                role=Role.MEMBER,
                password_hash=hash_password(E2E_PASSWORD),
                is_active=True,
            )
            manager = User(
                email=MANAGER_EMAIL,
                full_name="合成测试设备管理员",
                role=Role.EQUIPMENT_MANAGER,
                password_hash=hash_password(E2E_PASSWORD),
                is_active=True,
            )
            admin = User(
                email=ADMIN_EMAIL,
                full_name="合成测试系统管理员",
                role=Role.ADMIN,
                password_hash=hash_password(E2E_PASSWORD),
                is_active=True,
            )
            db.add_all([member, manager, admin])
            db.flush()
            db.add(
                Equipment(
                    name=EQUIPMENT_NAME,
                    asset_tag=ASSET_TAG,
                    category="影像设备",
                    description="仅用于端到端自动化测试的合成设备记录。",
                    location="合成测试仓库",
                    max_loan_hours=6,
                    booking_horizon_days=30,
                    is_active=True,
                    managers=[manager],
                )
            )
            db.commit()
    finally:
        engine.dispose()


def main() -> None:
    with TemporaryDirectory(prefix="campus-booking-e2e-") as temporary_directory:
        database_path = Path(temporary_directory) / "e2e.db"
        database_url = f"sqlite+pysqlite:///{database_path.as_posix()}"
        settings = Settings(
            environment="test",
            database_url=database_url,
            allowed_origins="http://127.0.0.1:5173,http://localhost:5173",
            cookie_secure=False,
        )
        seed_database(database_url)
        app = create_app(settings=settings)
        uvicorn.run(
            app,
            host="127.0.0.1",
            port=8000,
            log_level="warning",
        )


if __name__ == "__main__":
    main()
