from __future__ import annotations

from collections.abc import Callable, Generator
from dataclasses import dataclass
from typing import ClassVar

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import Settings
from app.database import Base, build_engine, build_session_factory
from app.main import create_app
from app.models import Role, User
from app.security import hash_password

ORIGIN = "http://testserver"
TEST_PASSWORD = "StrongPassword!123"


@dataclass(slots=True)
class TestContext:
    __test__: ClassVar[bool] = False

    app: FastAPI
    client: TestClient
    session_factory: Callable[[], Session]


def csrf_headers(client: TestClient) -> dict[str, str]:
    token = client.cookies.get("campus_csrf")
    return {
        "Origin": ORIGIN,
        **({"X-CSRF-Token": token} if token else {}),
    }


def create_user(
    session: Session,
    *,
    email: str,
    role: Role = Role.MEMBER,
    full_name: str | None = None,
    password: str = TEST_PASSWORD,
) -> User:
    user = User(
        email=email.lower(),
        full_name=full_name or email.split("@", 1)[0].title(),
        role=role,
        password_hash=hash_password(password),
        is_active=True,
    )
    session.add(user)
    session.commit()
    return user


def login(client: TestClient, email: str, password: str = TEST_PASSWORD) -> None:
    response = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
        headers={"Origin": ORIGIN},
    )
    assert response.status_code == 200, response.text


@pytest.fixture
def settings() -> Settings:
    return Settings(
        environment="test",
        database_url="sqlite+pysqlite:///:memory:",
        allowed_origins=ORIGIN,
        cookie_secure=False,
        session_ttl_hours=12,
    )


@pytest.fixture
def context(settings: Settings) -> Generator[TestContext, None, None]:
    engine = build_engine(settings.database_url)
    Base.metadata.create_all(engine)
    session_factory = build_session_factory(engine)
    app = create_app(settings=settings, engine=engine)
    client = TestClient(app, base_url=ORIGIN)
    try:
        yield TestContext(app=app, client=client, session_factory=session_factory)
    finally:
        client.close()
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture
def client(context: TestContext) -> TestClient:
    return context.client


@pytest.fixture
def admin(context: TestContext) -> TestClient:
    with context.session_factory() as db:
        create_user(
            db,
            email="admin@example.edu",
            full_name="Ada Admin",
            role=Role.ADMIN,
        )
    login(context.client, "admin@example.edu")
    return context.client


@pytest.fixture
def make_authenticated_client(
    context: TestContext,
) -> Callable[[str, Role], TestClient]:
    def factory(email: str, role: Role) -> TestClient:
        with context.session_factory() as db:
            create_user(db, email=email, role=role)
        authenticated = TestClient(context.app, base_url=ORIGIN)
        login(authenticated, email)
        return authenticated

    return factory
