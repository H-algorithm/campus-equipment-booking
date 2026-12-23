import type { ReservationStatus, Role } from "../api/types";

const dateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium",
  timeStyle: "short",
});

export const statusLabels: Record<ReservationStatus, string> = {
  PENDING: "待审批",
  APPROVED: "已批准",
  REJECTED: "已拒绝",
  CANCELLED: "已取消",
  CHECKED_OUT: "使用中",
  RETURNED: "已归还",
};

export const roleLabels: Record<Role, string> = {
  member: "普通成员",
  equipment_manager: "设备管理员",
  admin: "系统管理员",
};

export function formatDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : dateTimeFormatter.format(date);
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function toLocalInput(value: Date): string {
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(
    value.getHours(),
  )}:${pad(value.getMinutes())}`;
}

export function toIsoUtc(localValue: string): string | null {
  if (!localValue) {
    return null;
  }
  const date = new Date(localValue);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toLocalInputFromIso(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : toLocalInput(date);
}

export function defaultBookingWindow(hours = 2): { start: string; end: string } {
  const start = new Date();
  start.setSeconds(0, 0);
  start.setMinutes(start.getMinutes() < 30 ? 30 : 60);
  start.setHours(start.getHours() + 1);
  const end = new Date(start.getTime() + hours * 60 * 60 * 1000);
  return { start: toLocalInput(start), end: toLocalInput(end) };
}

export function roleAllowed(role: Role, allowed: readonly Role[]): boolean {
  return allowed.includes(role);
}
