from __future__ import annotations

from fastapi.testclient import TestClient

from app.models import Role
from tests.conftest import ORIGIN, TestContext, csrf_headers, login


def test_admin_user_management_role_changes_and_session_revocation(
    context: TestContext,
    admin: object,
) -> None:
    admin_client = context.client
    created = admin_client.post(
        "/api/v1/users",
        headers=csrf_headers(admin_client),
        json={
            "email": "student@example.edu",
            "full_name": "Sam Student",
            "role": Role.MEMBER.value,
            "password": "StrongPassword!123",
        },
    )
    assert created.status_code == 201
    user_id = created.json()["id"]

    student = TestClient(context.app, base_url=ORIGIN)
    login(student, "student@example.edu")
    assert student.get("/api/v1/auth/me").status_code == 200

    promoted = admin_client.patch(
        f"/api/v1/users/{user_id}",
        headers=csrf_headers(admin_client),
        json={"role": Role.EQUIPMENT_MANAGER.value},
    )
    assert promoted.status_code == 200
    assert promoted.json()["role"] == "equipment_manager"

    assert student.get("/api/v1/auth/me").status_code == 401
    login(student, "student@example.edu")
    reset = admin_client.post(
        f"/api/v1/users/{user_id}/reset-password",
        headers=csrf_headers(admin_client),
        json={"new_password": "AnotherStrongPass!456"},
    )
    assert reset.status_code == 200
    assert student.get("/api/v1/auth/me").status_code == 401

    login(student, "student@example.edu", password="AnotherStrongPass!456")
    revoke = admin_client.post(
        f"/api/v1/users/{user_id}/revoke-sessions",
        headers=csrf_headers(admin_client),
    )
    assert revoke.status_code == 204
    assert student.get("/api/v1/auth/me").status_code == 401


def test_last_active_admin_and_self_deactivation_are_protected(
    context: TestContext,
    admin: object,
) -> None:
    me = context.client.get("/api/v1/auth/me").json()
    self_deactivate = context.client.patch(
        f"/api/v1/users/{me['id']}",
        headers=csrf_headers(context.client),
        json={"is_active": False},
    )
    assert self_deactivate.status_code == 422

    last_admin = context.client.patch(
        f"/api/v1/users/{me['id']}",
        headers=csrf_headers(context.client),
        json={"role": Role.MEMBER.value},
    )
    assert last_admin.status_code == 422


def test_audit_log_is_admin_only_and_filterable(
    context: TestContext,
    admin: object,
) -> None:
    admin_client = context.client
    create_member = admin_client.post(
        "/api/v1/users",
        headers=csrf_headers(admin_client),
        json={
            "email": "member@example.edu",
            "full_name": "Member User",
            "role": Role.MEMBER.value,
            "password": "StrongPassword!123",
        },
    )
    assert create_member.status_code == 201

    member = TestClient(context.app, base_url=ORIGIN)
    login(member, "member@example.edu")
    assert member.get("/api/v1/audit").status_code == 403

    response = admin_client.get("/api/v1/audit?action=user.created&entity_type=user&page_size=10")
    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 1
    assert body["items"][0]["action"] == "user.created"
    assert body["items"][0]["details"]["email"] == "member@example.edu"
