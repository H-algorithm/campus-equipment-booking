import type {
  AuditEvent,
  AuditPage,
  Availability,
  Equipment,
  EquipmentCreateInput,
  EquipmentUpdateInput,
  LoginInput,
  Maintenance,
  MaintenanceCreateInput,
  MaintenanceUpdateInput,
  Reservation,
  ReservationCreateInput,
  ReservationPage,
  ReservationStatus,
  Role,
  User,
  UserCreateInput,
  UserPage,
  UserUpdateInput,
} from "./types";

type QueryValue = string | number | boolean | null | undefined | readonly string[];

export interface ProblemError {
  location?: string;
  message?: string;
  type?: string;
}

interface ProblemDetails {
  title?: string;
  detail?: string;
  status?: number;
  errors?: ProblemError[];
}

export class ApiError extends Error {
  readonly status: number;
  readonly title: string;
  readonly errors: ProblemError[];

  constructor(status: number, title: string, detail: string, errors: ProblemError[] = []) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.title = title;
    this.errors = errors;
  }
}

export function getCookie(name: string): string | undefined {
  if (typeof document === "undefined") {
    return undefined;
  }
  const prefix = `${encodeURIComponent(name)}=`;
  const cookie = document.cookie
    .split("; ")
    .find((entry) => entry.startsWith(prefix));
  return cookie ? decodeURIComponent(cookie.slice(prefix.length)) : undefined;
}

function queryString(params: object = {}): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params) as [string, QueryValue][]) {
    if (value === undefined || value === null || value === "") {
      continue;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        search.append(key, item);
      }
    } else {
      search.set(key, String(value));
    }
  }
  const result = search.toString();
  return result ? `?${result}` : "";
}

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, headers, ...init } = options;
  const method = (init.method ?? "GET").toUpperCase();
  const requestHeaders = new Headers(headers);
  const hasBody = body !== undefined;

  if (hasBody) {
    requestHeaders.set("Content-Type", "application/json");
  }
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
    const csrfToken = getCookie("campus_csrf");
    if (csrfToken) {
      requestHeaders.set("X-CSRF-Token", csrfToken);
    }
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      method,
      headers: requestHeaders,
      credentials: "include",
      body: hasBody ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "网络错误", "无法连接到服务，请检查网络后重试。");
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get("content-type") ?? "";
  const data: unknown = contentType.includes("json") ? await response.json() : null;

  if (!response.ok) {
    const problem = (data ?? {}) as ProblemDetails;
    const error = new ApiError(
      response.status,
      problem.title ?? "请求失败",
      problem.detail ?? `服务返回了错误状态 ${response.status}。`,
      problem.errors ?? [],
    );
    if (response.status === 401 && !path.endsWith("/auth/login")) {
      window.dispatchEvent(new CustomEvent("campus:unauthorized"));
    }
    throw error;
  }

  return data as T;
}

function json<T>(path: string, method: string, body?: unknown): Promise<T> {
  return request<T>(path, { method, ...(body === undefined ? {} : { body }) });
}

interface ListMineParams {
  status?: readonly ReservationStatus[];
  page?: number;
  page_size?: number;
}

interface ListManagedParams extends ListMineParams {
  equipment_id?: string;
  search?: string;
}

interface ListUsersParams {
  page?: number;
  page_size?: number;
  search?: string;
  role?: Role;
  is_active?: boolean;
}

interface ListAuditParams {
  page?: number;
  page_size?: number;
  action?: string;
  entity_type?: string;
  entity_id?: string;
  actor_id?: string;
  from?: string;
  to?: string;
}

export const api = {
  auth: {
    me: () => request<User>("/api/v1/auth/me"),
    login: (payload: LoginInput) => json<User>("/api/v1/auth/login", "POST", payload),
    logout: () => json<void>("/api/v1/auth/logout", "POST"),
  },
  equipment: {
    list: (params: { include_archived?: boolean; search?: string; category?: string } = {}) =>
      request<Equipment[]>(`/api/v1/equipment${queryString(params)}`),
    get: (id: string) => request<Equipment>(`/api/v1/equipment/${id}`),
    create: (payload: EquipmentCreateInput) =>
      json<Equipment>("/api/v1/equipment", "POST", payload),
    update: (id: string, payload: EquipmentUpdateInput) =>
      json<Equipment>(`/api/v1/equipment/${id}`, "PATCH", payload),
    archive: (id: string) => json<Equipment>(`/api/v1/equipment/${id}`, "DELETE"),
    assignManagers: (id: string, userIds: string[]) =>
      json<Equipment>(`/api/v1/equipment/${id}/managers`, "PUT", { user_ids: userIds }),
    availability: (id: string, startsAt: string, endsAt: string) =>
      request<Availability>(
        `/api/v1/equipment/${id}/availability${queryString({
          starts_at: startsAt,
          ends_at: endsAt,
        })}`,
      ),
  },
  maintenance: {
    list: (params: { equipment_id?: string; from?: string; to?: string } = {}) =>
      request<Maintenance[]>(`/api/v1/maintenance${queryString(params)}`),
    create: (payload: MaintenanceCreateInput) =>
      json<Maintenance>("/api/v1/maintenance", "POST", payload),
    update: (id: string, payload: MaintenanceUpdateInput) =>
      json<Maintenance>(`/api/v1/maintenance/${id}`, "PATCH", payload),
    remove: (id: string) => json<void>(`/api/v1/maintenance/${id}`, "DELETE"),
  },
  reservations: {
    create: (payload: ReservationCreateInput) =>
      json<Reservation>("/api/v1/reservations", "POST", payload),
    mine: (params: ListMineParams = {}) =>
      request<ReservationPage>(`/api/v1/reservations/mine${queryString(params)}`),
    manage: (params: ListManagedParams = {}) =>
      request<ReservationPage>(`/api/v1/reservations/manage${queryString(params)}`),
    get: (id: string) => request<Reservation>(`/api/v1/reservations/${id}`),
    transition: (
      id: string,
      action: "approve" | "reject" | "cancel" | "checkout" | "return",
      note?: string | null,
    ) =>
      json<Reservation>(
        `/api/v1/reservations/${id}/${action}`,
        "POST",
        note ? { note } : {},
      ),
  },
  users: {
    list: (params: ListUsersParams = {}) =>
      request<UserPage>(`/api/v1/users${queryString(params)}`),
    get: (id: string) => request<User>(`/api/v1/users/${id}`),
    create: (payload: UserCreateInput) => json<User>("/api/v1/users", "POST", payload),
    update: (id: string, payload: UserUpdateInput) =>
      json<User>(`/api/v1/users/${id}`, "PATCH", payload),
    resetPassword: (id: string, newPassword: string) =>
      json<User>(`/api/v1/users/${id}/reset-password`, "POST", {
        new_password: newPassword,
      }),
    revokeSessions: (id: string) =>
      json<void>(`/api/v1/users/${id}/revoke-sessions`, "POST"),
  },
  audit: {
    list: (params: ListAuditParams = {}) =>
      request<AuditPage>(`/api/v1/audit${queryString(params)}`),
  },
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.errors.length > 0) {
      return error.errors
        .map((item) => item.message)
        .filter(Boolean)
        .join("；");
    }
    return error.message;
  }
  return error instanceof Error ? error.message : "发生未知错误。";
}

export type { AuditEvent };
