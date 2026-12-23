from __future__ import annotations

from app.models import Role
from tests.conftest import TestContext, csrf_headers


def test_admin_equipment_lifecycle_and_manager_assignment(
    context: TestContext,
    admin: object,
    make_authenticated_client: object,
) -> None:
    client = context.client
    manager_create = client.post(
        "/api/v1/users",
        headers=csrf_headers(client),
        json={
            "email": "manager@example.edu",
            "full_name": "Morgan Manager",
            "role": Role.EQUIPMENT_MANAGER.value,
            "password": "StrongPassword!123",
        },
    )
    assert manager_create.status_code == 201, manager_create.text
    manager_id = manager_create.json()["id"]

    created = client.post(
        "/api/v1/equipment",
        headers=csrf_headers(client),
        json={
            "name": "Field Camera Kit",
            "asset_tag": "CAM-001",
            "category": "Photography",
            "description": "Mirrorless camera with two lenses",
            "location": "Media Lab 204",
            "max_loan_hours": 48,
            "booking_horizon_days": 45,
        },
    )
    assert created.status_code == 201, created.text
    equipment = created.json()
    equipment_id = equipment["id"]

    duplicate = client.post(
        "/api/v1/equipment",
        headers=csrf_headers(client),
        json={
            "name": "Duplicate Camera",
            "asset_tag": "cam-001",
            "category": "Photography",
            "location": "Media Lab 204",
        },
    )
    assert duplicate.status_code == 409

    assigned = client.put(
        f"/api/v1/equipment/{equipment_id}/managers",
        headers=csrf_headers(client),
        json={"user_ids": [manager_id]},
    )
    assert assigned.status_code == 200
    assert [item["email"] for item in assigned.json()["managers"]] == ["manager@example.edu"]

    updated = client.patch(
        f"/api/v1/equipment/{equipment_id}",
        headers=csrf_headers(client),
        json={"location": "Media Lab 208", "max_loan_hours": 72},
    )
    assert updated.status_code == 200
    assert updated.json()["location"] == "Media Lab 208"
    assert updated.json()["max_loan_hours"] == 72

    archived = client.delete(
        f"/api/v1/equipment/{equipment_id}",
        headers=csrf_headers(client),
    )
    assert archived.status_code == 200
    assert archived.json()["is_active"] is False
    assert client.get("/api/v1/equipment").json() == []
    assert len(client.get("/api/v1/equipment?include_archived=true").json()) == 1


def test_equipment_mutations_require_admin(context: TestContext) -> None:
    with context.session_factory() as db:
        from tests.conftest import create_user

        create_user(db, email="member@example.edu")

    from tests.conftest import login

    login(context.client, "member@example.edu")
    response = context.client.post(
        "/api/v1/equipment",
        headers=csrf_headers(context.client),
        json={
            "name": "Unauthorized Asset",
            "asset_tag": "NO-001",
            "category": "Test",
            "location": "Nowhere",
        },
    )
    assert response.status_code == 403


def test_manager_assignment_rejects_non_manager_accounts(
    context: TestContext,
    admin: object,
) -> None:
    client = context.client
    member = client.post(
        "/api/v1/users",
        headers=csrf_headers(client),
        json={
            "email": "member@example.edu",
            "full_name": "Member User",
            "role": Role.MEMBER.value,
            "password": "StrongPassword!123",
        },
    ).json()
    equipment = client.post(
        "/api/v1/equipment",
        headers=csrf_headers(client),
        json={
            "name": "Oscilloscope",
            "asset_tag": "LAB-001",
            "category": "Electronics",
            "location": "Lab 101",
        },
    ).json()
    response = client.put(
        f"/api/v1/equipment/{equipment['id']}/managers",
        headers=csrf_headers(client),
        json={"user_ids": [member["id"]]},
    )
    assert response.status_code == 422
