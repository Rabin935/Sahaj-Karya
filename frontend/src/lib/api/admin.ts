import { apiFetch } from "./client";
import type { AuditLog, Paginated, Role, Sector } from "./types";

export function updateUserRole(userId: string, role: Role, stepUpToken: string) {
  return apiFetch<{ id: string; email: string; role: Role }>(`/api/admin/users/${userId}/role`, {
    method: "PATCH",
    body: JSON.stringify({ role }),
    stepUpToken,
  });
}

export interface AuditLogQuery {
  actorId?: string;
  action?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export function getAuditLogs(params: AuditLogQuery = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== "" && qs.set(k, String(v)));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiFetch<Paginated<AuditLog>>(`/api/admin/audit-logs${suffix}`);
}

export function getConfig() {
  return apiFetch<{ sectors: Sector[]; roles: Role[]; leaveTypes: string[]; docTypes: string[]; paymentGateway: string }>("/api/admin/config");
}
