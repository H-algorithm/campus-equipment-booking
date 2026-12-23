from __future__ import annotations

import os
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest

from app.database import Base, build_engine, build_session_factory, utcnow
from app.errors import AppError
from app.models import Equipment, Role, User
from app.security import hash_password
from app.services import create_reservation


@pytest.mark.skipif(
    not os.getenv("TEST_DATABASE_URL"),
    reason="Set TEST_DATABASE_URL to run the PostgreSQL locking test.",
)
def test_postgresql_equipment_lock_serializes_competing_reservations() -> None:
    database_url = os.environ["TEST_DATABASE_URL"]
    if not database_url.startswith("postgresql"):
        pytest.skip("The concurrency test requires PostgreSQL.")

    engine = build_engine(database_url)
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    session_factory = build_session_factory(engine)
    try:
        with session_factory() as db:
            equipment = Equipment(
                name="Lock Test Camera",
                asset_tag=f"LOCK-{uuid.uuid4().hex[:8]}",
                category="Test",
                description="",
                location="Test Lab",
                max_loan_hours=24,
                booking_horizon_days=30,
                is_active=True,
            )
            users = [
                User(
                    email=f"lock-{index}-{uuid.uuid4().hex[:6]}@example.edu",
                    full_name=f"Lock User {index}",
                    role=Role.MEMBER,
                    password_hash=hash_password("StrongPassword!123"),
                    is_active=True,
                )
                for index in range(2)
            ]
            db.add_all([equipment, *users])
            db.commit()
            equipment_id = equipment.id
            user_ids = [user.id for user in users]

        start_at = utcnow().replace(microsecond=0) + timedelta(days=1)
        end_at = start_at + timedelta(hours=2)
        barrier = threading.Barrier(2)

        def attempt(user_id: uuid.UUID) -> str:
            with session_factory() as db:
                actor = db.get(User, user_id)
                assert actor is not None
                barrier.wait(timeout=10)
                try:
                    create_reservation(
                        db,
                        actor=actor,
                        equipment_id=equipment_id,
                        starts_at=start_at,
                        ends_at=end_at,
                        purpose="Concurrent booking",
                    )
                    db.commit()
                    return "created"
                except AppError as exc:
                    db.rollback()
                    assert exc.status_code == 409
                    return "conflict"

        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(attempt, user_ids))

        assert sorted(outcomes) == ["conflict", "created"]
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()
