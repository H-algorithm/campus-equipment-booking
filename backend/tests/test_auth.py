from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select

from app.config import Settings
from app.database import utcnow
from app.models import LoginAttempt, Role
from app.models import Session as AuthSession
from tests.conftest import (
    ORIGIN,
    TEST_PASSWORD,
    TestContext,
    create_user,
    csrf_headers,
    login,
)


def test_login_me_logout_and_session_revocation(context: TestContext) -> None:
    with context.session_factory() as db:
        user = create_user(db, email="student@example.edu")

    client = context.client
    response = client.post(
        "/api/v1/auth/login",
        json={"email": "STUDENT@example.edu", "password": TEST_PASSWORD},
        headers={"Origin": ORIGIN},
    )
    assert response.status_code == 200
    assert response.json()["role"] == Role.MEMBER
    assert client.cookies.get("campus_session")
    assert client.cookies.get("campus_csrf")

    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["id"] == str(user.id)

    sessions = client.get("/api/v1/auth/sessions")
    assert sessions.status_code == 200
    assert len(sessions.json()) == 1
    assert sessions.json()[0]["is_current"] is True

    logout = client.post("/api/v1/auth/logout", headers=csrf_headers(client))
    assert logout.status_code == 204
    assert client.get("/api/v1/auth/me").status_code == 401

    with context.session_factory() as db:
        stored = db.scalar(select(AuthSession))
        assert stored is not None
        assert stored.revoked_at is not None


def test_login_rejects_bad_password_and_unknown_origin(context: TestContext) -> None:
    with context.session_factory() as db:
        create_user(db, email="student@example.edu")

    bad_password = context.client.post(
        "/api/v1/auth/login",
        json={"email": "student@example.edu", "password": "wrong"},
        headers={"Origin": ORIGIN},
    )
    assert bad_password.status_code == 401
    assert bad_password.headers["content-type"].startswith("application/problem+json")

    bad_origin = context.client.post(
        "/api/v1/auth/login",
        json={"email": "student@example.edu", "password": TEST_PASSWORD},
        headers={"Origin": "https://attacker.example"},
    )
    assert bad_origin.status_code == 403


def test_mutating_request_requires_matching_csrf_token(context: TestContext) -> None:
    with context.session_factory() as db:
        create_user(db, email="student@example.edu")
    login(context.client, "student@example.edu")

    missing = context.client.post(
        "/api/v1/auth/logout",
        headers={"Origin": ORIGIN},
    )
    assert missing.status_code == 403

    mismatch = context.client.post(
        "/api/v1/auth/logout",
        headers={"Origin": ORIGIN, "X-CSRF-Token": "wrong-token"},
    )
    assert mismatch.status_code == 403


def test_inactive_user_and_expired_session_cannot_authenticate(context: TestContext) -> None:
    with context.session_factory() as db:
        user = create_user(db, email="inactive@example.edu")
        user.is_active = False
        db.commit()

    blocked = context.client.post(
        "/api/v1/auth/login",
        json={"email": "inactive@example.edu", "password": TEST_PASSWORD},
        headers={"Origin": ORIGIN},
    )
    assert blocked.status_code == 401

    with context.session_factory() as db:
        user = create_user(db, email="expired@example.edu")
    login(context.client, "expired@example.edu")
    with context.session_factory() as db:
        stored = db.scalar(select(AuthSession).where(AuthSession.user_id == user.id))
        assert stored is not None
        stored.expires_at = utcnow() - timedelta(seconds=1)
        db.commit()
    assert context.client.get("/api/v1/auth/me").status_code == 401


def test_login_attempts_lock_account_and_return_retry_after(context: TestContext) -> None:
    with context.session_factory() as db:
        create_user(db, email="student@example.edu")

    client = context.client
    responses = [
        client.post(
            "/api/v1/auth/login",
            json={"email": "STUDENT@example.edu", "password": "wrong"},
            headers={"Origin": ORIGIN},
        )
        for _ in range(5)
    ]
    assert [response.status_code for response in responses] == [401, 401, 401, 401, 429]
    assert all(
        response.headers["content-type"].startswith("application/problem+json")
        for response in responses
    )
    assert "Retry-After" not in responses[3].headers
    assert int(responses[4].headers["Retry-After"]) > 0

    locked_correct_password = client.post(
        "/api/v1/auth/login",
        json={"email": "student@example.edu", "password": TEST_PASSWORD},
        headers={"Origin": ORIGIN},
    )
    assert locked_correct_password.status_code == 429
    assert locked_correct_password.json()["type"] == "urn:campus-booking:problem:rate-limit"
    assert int(locked_correct_password.headers["Retry-After"]) > 0

    with context.session_factory() as db:
        attempts = list(db.scalars(select(LoginAttempt)).all())
        assert len(attempts) == 5
        assert {attempt.email for attempt in attempts} == {"student@example.edu"}
        expired_at = utcnow() - timedelta(minutes=16)
        for attempt in attempts:
            attempt.created_at = expired_at
        db.commit()

    login(client, "student@example.edu")
    with context.session_factory() as db:
        assert db.scalar(select(LoginAttempt.id).limit(1)) is None


def test_successful_login_clears_failed_attempts(context: TestContext) -> None:
    with context.session_factory() as db:
        create_user(db, email="student@example.edu")

    for _ in range(2):
        response = context.client.post(
            "/api/v1/auth/login",
            json={"email": "student@example.edu", "password": "wrong"},
            headers={"Origin": ORIGIN},
        )
        assert response.status_code == 401

    login(context.client, "student@example.edu")
    with context.session_factory() as db:
        assert db.scalar(select(LoginAttempt.id).limit(1)) is None


def test_unknown_email_attempts_are_also_rate_limited(context: TestContext) -> None:
    responses = [
        context.client.post(
            "/api/v1/auth/login",
            json={"email": "missing@example.edu", "password": "wrong"},
            headers={"Origin": ORIGIN},
        )
        for _ in range(5)
    ]
    assert [response.status_code for response in responses] == [401, 401, 401, 401, 429]
    with context.session_factory() as db:
        attempts = list(db.scalars(select(LoginAttempt)).all())
        assert len(attempts) == 5
        assert {attempt.email for attempt in attempts} == {"missing@example.edu"}


def test_bootstrap_admin_is_idempotent(context: TestContext) -> None:
    from app.bootstrap import ensure_bootstrap_admin
    from app.models import User

    settings = Settings(
        environment="test",
        database_url="sqlite+pysqlite:///:memory:",
        bootstrap_admin_email="ops@example.edu",
        bootstrap_admin_password=TEST_PASSWORD,
        bootstrap_admin_name="Operations",
    )
    with context.session_factory() as db:
        assert ensure_bootstrap_admin(db, settings).created is True
        assert ensure_bootstrap_admin(db, settings).created is False
        admin = db.scalar(select(User).where(User.email == "ops@example.edu"))
        assert admin is not None
        assert admin.role == Role.ADMIN
