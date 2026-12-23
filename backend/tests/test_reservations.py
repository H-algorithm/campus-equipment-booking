from __future__ import annotations

from datetime import UTC, datetime, timedelta
from urllib.parse import quote

from fastapi.testclient import TestClient

from app.models import Role
from tests.conftest import ORIGIN, TestContext, csrf_headers, login


def iso(value: datetime) -> str:
    return value.isoformat()


def make_equipment(client: TestClient, **overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "name": "Portable Speaker",
        "asset_tag": f"SPK-{datetime.now(UTC).timestamp():.6f}",
        "category": "Audio",
        "description": "Battery-powered PA speaker",
        "location": "Student Center Desk",
        "max_loan_hours": 6,
        "booking_horizon_days": 30,
    }
    payload.update(overrides)
    response = client.post(
        "/api/v1/equipment",
        headers=csrf_headers(client),
        json=payload,
    )
    assert response.status_code == 201, response.text
    return response.json()


def create_account(client: TestClient, email: str, role: Role) -> dict[str, object]:
    response = client.post(
        "/api/v1/users",
        headers=csrf_headers(client),
        json={
            "email": email,
            "full_name": email.split("@", 1)[0].title(),
            "role": role.value,
            "password": "StrongPassword!123",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def assign_manager(client: TestClient, equipment_id: str, user_id: str) -> None:
    response = client.put(
        f"/api/v1/equipment/{equipment_id}/managers",
        headers=csrf_headers(client),
        json={"user_ids": [user_id]},
    )
    assert response.status_code == 200, response.text


def test_reservation_workflow_and_audit_trail(
    context: TestContext,
    admin: object,
) -> None:
    admin_client = context.client
    manager = create_account(admin_client, "manager@example.edu", Role.EQUIPMENT_MANAGER)
    create_account(admin_client, "member@example.edu", Role.MEMBER)
    equipment = make_equipment(admin_client)
    assign_manager(admin_client, str(equipment["id"]), str(manager["id"]))

    member_client = TestClient(context.app, base_url=ORIGIN)
    login(member_client, "member@example.edu")
    manager_client = TestClient(context.app, base_url=ORIGIN)
    login(manager_client, "manager@example.edu")

    start = (datetime.now(UTC) + timedelta(days=1)).replace(microsecond=0)
    end = start + timedelta(hours=2)
    created = member_client.post(
        "/api/v1/reservations",
        headers=csrf_headers(member_client),
        json={
            "equipment_id": equipment["id"],
            "starts_at": iso(start),
            "ends_at": iso(end),
            "purpose": "Student club welcome event",
        },
    )
    assert created.status_code == 201, created.text
    reservation = created.json()
    assert reservation["status"] == "PENDING"
    assert reservation["requester"]["email"] == "member@example.edu"

    queue = manager_client.get("/api/v1/reservations/manage?status=PENDING")
    assert queue.status_code == 200
    assert queue.json()["total"] == 1

    approved = manager_client.post(
        f"/api/v1/reservations/{reservation['id']}/approve",
        headers=csrf_headers(manager_client),
        json={"note": "Approved for pickup after 16:00"},
    )
    assert approved.status_code == 200
    assert approved.json()["status"] == "APPROVED"
    assert approved.json()["review_note"] == "Approved for pickup after 16:00"

    checked_out = manager_client.post(
        f"/api/v1/reservations/{reservation['id']}/checkout",
        headers=csrf_headers(manager_client),
    )
    assert checked_out.status_code == 200
    assert checked_out.json()["status"] == "CHECKED_OUT"
    assert checked_out.json()["checked_out_at"] is not None

    returned = manager_client.post(
        f"/api/v1/reservations/{reservation['id']}/return",
        headers=csrf_headers(manager_client),
    )
    assert returned.status_code == 200
    assert returned.json()["status"] == "RETURNED"
    assert returned.json()["returned_at"] is not None

    mine = member_client.get("/api/v1/reservations/mine")
    assert mine.status_code == 200
    assert mine.json()["total"] == 1

    audit = admin_client.get("/api/v1/audit?entity_type=reservation&page_size=100")
    assert audit.status_code == 200
    actions = {event["action"] for event in audit.json()["items"]}
    assert {
        "reservation.created",
        "reservation.approve",
        "reservation.checkout",
        "reservation.return",
    } <= actions


def test_overlap_boundaries_cancel_and_illegal_transitions(
    context: TestContext,
    admin: object,
) -> None:
    admin_client = context.client
    manager = create_account(admin_client, "manager@example.edu", Role.EQUIPMENT_MANAGER)
    create_account(admin_client, "member@example.edu", Role.MEMBER)
    equipment = make_equipment(admin_client)
    assign_manager(admin_client, str(equipment["id"]), str(manager["id"]))

    member_client = TestClient(context.app, base_url=ORIGIN)
    login(member_client, "member@example.edu")
    manager_client = TestClient(context.app, base_url=ORIGIN)
    login(manager_client, "manager@example.edu")

    start = (datetime.now(UTC) + timedelta(days=2)).replace(microsecond=0)
    end = start + timedelta(hours=2)
    first = member_client.post(
        "/api/v1/reservations",
        headers=csrf_headers(member_client),
        json={
            "equipment_id": equipment["id"],
            "starts_at": iso(start),
            "ends_at": iso(end),
            "purpose": "First booking",
        },
    )
    assert first.status_code == 201
    first_id = first.json()["id"]

    exact_overlap = member_client.post(
        "/api/v1/reservations",
        headers=csrf_headers(member_client),
        json={
            "equipment_id": equipment["id"],
            "starts_at": iso(start),
            "ends_at": iso(end),
            "purpose": "Exact overlap",
        },
    )
    assert exact_overlap.status_code == 409

    adjacent = member_client.post(
        "/api/v1/reservations",
        headers=csrf_headers(member_client),
        json={
            "equipment_id": equipment["id"],
            "starts_at": iso(end),
            "ends_at": iso(end + timedelta(hours=1)),
            "purpose": "Adjacent booking",
        },
    )
    assert adjacent.status_code == 201

    cannot_checkout_pending = manager_client.post(
        f"/api/v1/reservations/{first_id}/checkout",
        headers=csrf_headers(manager_client),
    )
    assert cannot_checkout_pending.status_code == 409

    cancelled = member_client.post(
        f"/api/v1/reservations/{first_id}/cancel",
        headers=csrf_headers(member_client),
    )
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "CANCELLED"

    released = member_client.post(
        "/api/v1/reservations",
        headers=csrf_headers(member_client),
        json={
            "equipment_id": equipment["id"],
            "starts_at": iso(start),
            "ends_at": iso(end),
            "purpose": "Replacement booking",
        },
    )
    assert released.status_code == 201


def test_availability_query_and_validation_limits(
    context: TestContext,
    admin: object,
) -> None:
    admin_client = context.client
    member = create_account(admin_client, "member@example.edu", Role.MEMBER)
    assert member["role"] == Role.MEMBER.value
    equipment = make_equipment(admin_client, max_loan_hours=2, booking_horizon_days=7)
    member_client = TestClient(context.app, base_url=ORIGIN)
    login(member_client, "member@example.edu")

    now = datetime.now(UTC).replace(microsecond=0)
    start = now + timedelta(days=1)
    end = start + timedelta(hours=1)
    query = f"?starts_at={quote(iso(start))}&ends_at={quote(iso(end))}"
    availability = member_client.get(f"/api/v1/equipment/{equipment['id']}/availability{query}")
    assert availability.status_code == 200
    assert availability.json() == {
        "available": True,
        "reservation_conflict": False,
        "maintenance_conflict": False,
    }

    too_long = member_client.post(
        "/api/v1/reservations",
        headers=csrf_headers(member_client),
        json={
            "equipment_id": equipment["id"],
            "starts_at": iso(start),
            "ends_at": iso(start + timedelta(hours=3)),
            "purpose": "Too long",
        },
    )
    assert too_long.status_code == 422

    too_far = member_client.post(
        "/api/v1/reservations",
        headers=csrf_headers(member_client),
        json={
            "equipment_id": equipment["id"],
            "starts_at": iso(now + timedelta(days=8)),
            "ends_at": iso(now + timedelta(days=8, hours=1)),
            "purpose": "Too far ahead",
        },
    )
    assert too_far.status_code == 422

    in_past = member_client.post(
        "/api/v1/reservations",
        headers=csrf_headers(member_client),
        json={
            "equipment_id": equipment["id"],
            "starts_at": iso(now - timedelta(hours=2)),
            "ends_at": iso(now - timedelta(hours=1)),
            "purpose": "Past booking",
        },
    )
    assert in_past.status_code == 422


def test_timezone_offsets_are_normalized_to_utc(
    context: TestContext,
    admin: object,
) -> None:
    admin_client = context.client
    create_account(admin_client, "member@example.edu", Role.MEMBER)
    equipment = make_equipment(admin_client)
    member_client = TestClient(context.app, base_url=ORIGIN)
    login(member_client, "member@example.edu")

    local_tz = datetime.now(UTC).astimezone().tzinfo
    start_local = (
        (datetime.now(UTC) + timedelta(days=1))
        .replace(
            microsecond=0,
            tzinfo=UTC,
        )
        .astimezone(local_tz)
    )
    end_local = start_local + timedelta(hours=1)
    created = member_client.post(
        "/api/v1/reservations",
        headers=csrf_headers(member_client),
        json={
            "equipment_id": equipment["id"],
            "starts_at": start_local.isoformat(),
            "ends_at": end_local.isoformat(),
            "purpose": "Timezone check",
        },
    )
    assert created.status_code == 201, created.text
    assert created.json()["starts_at"].endswith("Z")
    assert datetime.fromisoformat(created.json()["starts_at"]) == start_local.astimezone(UTC)


def test_unassigned_manager_cannot_approve_or_view_reservation(
    context: TestContext,
    admin: object,
) -> None:
    admin_client = context.client
    create_account(admin_client, "manager@example.edu", Role.EQUIPMENT_MANAGER)
    create_account(admin_client, "member@example.edu", Role.MEMBER)
    equipment = make_equipment(admin_client)

    member_client = TestClient(context.app, base_url=ORIGIN)
    login(member_client, "member@example.edu")
    manager_client = TestClient(context.app, base_url=ORIGIN)
    login(manager_client, "manager@example.edu")
    start = datetime.now(UTC) + timedelta(days=1)
    reservation = member_client.post(
        "/api/v1/reservations",
        headers=csrf_headers(member_client),
        json={
            "equipment_id": equipment["id"],
            "starts_at": iso(start),
            "ends_at": iso(start + timedelta(hours=1)),
            "purpose": "Permission test",
        },
    ).json()

    assert manager_client.get("/api/v1/reservations/manage").json()["total"] == 0
    assert manager_client.get(f"/api/v1/reservations/{reservation['id']}").status_code == 403
    assert (
        manager_client.post(
            f"/api/v1/reservations/{reservation['id']}/approve",
            headers=csrf_headers(manager_client),
        ).status_code
        == 403
    )
