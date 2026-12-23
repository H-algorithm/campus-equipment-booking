import type { components } from "./schema";

type Schemas = components["schemas"];

export type AuditEvent = Schemas["AuditOut"];
export type Availability = Schemas["AvailabilityOut"];
export type Equipment = Schemas["EquipmentOut"];
export type EquipmentCreateInput = Schemas["EquipmentCreate"];
export type EquipmentUpdateInput = Schemas["EquipmentUpdate"];
export type LoginInput = Schemas["LoginRequest"];
export type Maintenance = Schemas["MaintenanceOut"];
export type MaintenanceCreateInput = Schemas["MaintenanceCreate"];
export type MaintenanceUpdateInput = Schemas["MaintenanceUpdate"];
export type Reservation = Schemas["ReservationOut"];
export type ReservationCreateInput = Schemas["ReservationCreate"];
export type ReservationStatus = Schemas["ReservationStatus"];
export type Role = Schemas["Role"];
export type User = Schemas["UserOut"];
export type UserCreateInput = Schemas["UserCreate"];
export type UserUpdateInput = Schemas["UserUpdate"];
export type AuditPage = Schemas["Page_AuditOut_"];
export type ReservationPage = Schemas["Page_ReservationOut_"];
export type UserPage = Schemas["Page_UserOut_"];
