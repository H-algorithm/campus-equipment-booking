from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from app.models import Role
from tests.conftest import ORIGIN, TestContext, csrf_headers, login
from tests.test_reservations import assign_manager, create_account, iso, make_equipment


def test_maintenance_conflicts_and_crud(
    context: TestContext,
    admin: object,
) -> None:
    admin_client = context.client
    manager = create_account(admin_client, "manager@example.edu", Role.EQUIPMENT_MANAGER)
    create_account(admin_client, "member@example.edu", Role.MEMBER)
    equipment = make_equipment(admin_client)
    assign_manager(admin_client, str(equipment["id"]), str(manager["id"]))

    manager_client = TestClient(context.app, base_url=ORIGIN)
    login(manager_client, "manager@example.edu")
    member_client = TestClient(context.app, base_url=ORIGIN)
    login(member_client, "member@example.edu")

    start = (datetime.now(UTC) + timedelta(days=2)).replace(microsecond=0)
    end = start + timedelta(hours=2)
    booking = member_client.post(
        "/api/v1/reservations",
        headers=csrf_headers(member_client),
        json={
            "equipment_id": equipment["id"],
            "starts_at": iso(start),
            "ends_at": iso(end),
            "purpose": "Existing reservation",
        },
    )
    assert booking.status_code == 201

    conflicting = manager_client.post(
        "/api/v1/maintenance",
        headers=csrf_headers(manager_client),
        json={
            "equipment_id": equipment["id"],
            "reason": "Speaker replacement",
            "starts_at": iso(start + timedelta(minutes=30)),
            "ends_at": iso(end + timedelta(hours=1)),
        },
    )
    assert conflicting.status_code == 409

    window = manager_client.post(
        "/api/v1/maintenance",
        headers=csrf_headers(manager_client),
        json={
            "equipment_id": equipment["id"],
            "reason": "Routine inspection",
            "starts_at": iso(end),
            "ends_at": iso(end + timedelta(hours=1)),
        },
    )
    assert window.status_code == 201, window.text
    window_id = window.json()["id"]

    blocked = member_client.post(
        "/api/v1/reservations",
        headers=csrf_headers(member_client),
        json={
            "equipment_id": equipment["id"],
            "starts_at": iso(end),
            "ends_at": iso(end + timedelta(minutes=30)),
            "purpose": "Conflicts with maintenance",
        },
    )
    assert blocked.status_code == 409

    updated = manager_client.patch(
        f"/api/v1/maintenance/{window_id}",
        headers=csrf_headers(manager_client),
        json={"reason": "Full diagnostic", "ends_at": iso(end + timedelta(hours=2))},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["reason"] == "Full diagnostic"

    listing = member_client.get(f"/api/v1/maintenance?equipment_id={equipment['id']}")
    assert listing.status_code == 200
    assert len(listing.json()) == 1

    removed = manager_client.delete(
        f"/api/v1/maintenance/{window_id}",
        headers=csrf_headers(manager_client),
    )
    assert removed.status_code == 204
    assert member_client.get("/api/v1/maintenance").json() == []


def test_unassigned_manager_cannot_manage_maintenance(
    context: TestContext,
    admin: object,
) -> None:
    admin_client = context.client
    create_account(admin_client, "manager@example.edu", Role.EQUIPMENT_MANAGER)
    equipment = make_equipment(admin_client)
    manager_client = TestClient(context.app, base_url=ORIGIN)
    login(manager_client, "manager@example.edu")
    start = datetime.now(UTC) + timedelta(days=1)
    response = manager_client.post(
        "/api/v1/maintenance",
        headers=csrf_headers(manager_client),
        json={
            "equipment_id": equipment["id"],
            "reason": "Unauthorized maintenance",
            "starts_at": iso(start),
            "ends_at": iso(start + timedelta(hours=1)),
        },
    )
    assert response.status_code == 403
