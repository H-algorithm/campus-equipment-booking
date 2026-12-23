from __future__ import annotations

from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.models import Role, User
from tests.conftest import ORIGIN, TestContext, csrf_headers


def assert_security_headers(headers: Any) -> None:
    assert headers["x-content-type-options"] == "nosniff"
    assert headers["x-frame-options"] == "DENY"
    assert headers["referrer-policy"] == "strict-origin-when-cross-origin"
    assert headers["permissions-policy"] == "camera=(), microphone=(), geolocation=()"


def test_api_security_headers_cover_success_and_problem_responses(context: TestContext) -> None:
    success = context.client.get("/health/live")
    assert success.status_code == 200
    assert_security_headers(success.headers)

    problem = context.client.post(
        "/api/v1/auth/login",
        json={"email": "missing@example.edu", "password": "wrong"},
        headers={"Origin": ORIGIN},
    )
    assert problem.status_code == 401
    assert_security_headers(problem.headers)


def test_ready_returns_problem_response_when_database_is_unavailable(
    context: TestContext,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class BrokenSession:
        def __enter__(self) -> BrokenSession:
            return self

        def __exit__(self, *_: object) -> None:
            return None

        def rollback(self) -> None:
            return None

        def execute(self, *_: object, **__: object) -> None:
            raise OperationalError("SELECT 1", {}, RuntimeError("database unavailable"))

    monkeypatch.setattr(context.app.state, "session_factory", BrokenSession)
    response = context.client.get("/health/ready")
    assert response.status_code == 503
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json() == {
        "type": "urn:campus-booking:problem:service-unavailable",
        "title": "Service unavailable",
        "status": 503,
        "detail": "The database is unavailable.",
        "instance": "/health/ready",
    }


def test_validation_errors_use_a_unified_problem_response(context: TestContext) -> None:
    too_long = context.client.post(
        "/api/v1/auth/login",
        json={"email": "student@example.edu", "password": "x" * 257},
        headers={"Origin": ORIGIN},
    )
    assert too_long.status_code == 422
    assert too_long.headers["content-type"].startswith("application/problem+json")
    body = too_long.json()
    assert body["type"] == "urn:campus-booking:problem:validation"
    assert body["status"] == 422
    assert body["instance"] == "/api/v1/auth/login"
    assert body["errors"][0]["location"] == "body.password"

    maximum_length = context.client.post(
        "/api/v1/auth/login",
        json={"email": "student@example.edu", "password": "x" * 256},
        headers={"Origin": ORIGIN},
    )
    assert maximum_length.status_code == 401


def test_failed_write_commit_rolls_back_database_changes(
    context: TestContext,
    admin: object,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fail_commit(_: Session) -> None:
        raise RuntimeError("simulated commit failure")

    monkeypatch.setattr(Session, "commit", fail_commit)
    with pytest.raises(RuntimeError, match="simulated commit failure"):
        context.client.post(
            "/api/v1/users",
            headers=csrf_headers(context.client),
            json={
                "email": "rollback@example.edu",
                "full_name": "Rollback User",
                "role": Role.MEMBER.value,
                "password": "StrongPassword!123",
            },
        )

    with context.session_factory() as db:
        assert db.scalar(select(User.id).where(User.email == "rollback@example.edu")) is None
