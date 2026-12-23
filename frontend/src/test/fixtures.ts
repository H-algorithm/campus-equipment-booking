import type {
  Availability,
  Equipment,
  Reservation,
  Role,
  User,
} from "../api/types";

const SYNTHETIC_CREATED_AT = "2026-01-01T00:00:00Z";

const ROLE_NAMES: Record<Role, string> = {
  member: "合成测试成员",
  equipment_manager: "合成测试设备管理员",
  admin: "合成测试系统管理员",
};

export function makeUser(role: Role): User {
  return {
    id: `00000000-0000-4000-8000-00000000000${role === "member" ? "1" : role === "equipment_manager" ? "2" : "3"}`,
    email: `synthetic-${role}@example.edu`,
    full_name: ROLE_NAMES[role],
    role,
    is_active: true,
    created_at: SYNTHETIC_CREATED_AT,
    updated_at: SYNTHETIC_CREATED_AT,
  };
}

export function makeEquipment(manager = makeUser("equipment_manager")): Equipment {
  return {
    id: "10000000-0000-4000-8000-000000000001",
    name: "合成测试投影仪",
    asset_tag: "SYNTH-PROJ-001",
    category: "影像设备",
    description: "仅用于自动化测试的合成设备记录。",
    location: "合成测试仓库",
    max_loan_hours: 6,
    booking_horizon_days: 30,
    is_active: true,
    managers: [
      {
        id: manager.id,
        email: manager.email,
        full_name: manager.full_name,
      },
    ],
    created_at: SYNTHETIC_CREATED_AT,
    updated_at: SYNTHETIC_CREATED_AT,
  };
}

export function makeReservation(
  member = makeUser("member"),
  manager = makeUser("equipment_manager"),
  status: Reservation["status"] = "PENDING",
): Reservation {
  const equipment = makeEquipment(manager);
  return {
    id: "20000000-0000-4000-8000-000000000001",
    equipment: {
      id: equipment.id,
      name: equipment.name,
      asset_tag: equipment.asset_tag,
      category: equipment.category,
      location: equipment.location,
      is_active: equipment.is_active,
    },
    requester: {
      id: member.id,
      email: member.email,
      full_name: member.full_name,
    },
    purpose: "合成测试课程项目拍摄",
    starts_at: "2026-01-15T01:30:00Z",
    ends_at: "2026-01-15T03:30:00Z",
    status,
    reviewer: null,
    reviewed_at: null,
    review_note: null,
    checked_out_by: null,
    checked_out_at: null,
    returned_by: null,
    returned_at: null,
    created_at: SYNTHETIC_CREATED_AT,
    updated_at: SYNTHETIC_CREATED_AT,
  };
}

export function makeAvailability(available = true): Availability {
  return {
    available,
    reservation_conflict: !available,
    maintenance_conflict: false,
  };
}
