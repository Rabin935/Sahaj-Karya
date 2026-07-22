import { apiFetch } from "./client";
import type { LeaveRequest, LeaveType } from "./types";

export function createLeaveRequest(input: { type: LeaveType; startDate: string; endDate: string; reason?: string }) {
  return apiFetch<LeaveRequest>("/api/leave", { method: "POST", body: JSON.stringify(input) });
}

export function getMyLeave() {
  return apiFetch<LeaveRequest[]>("/api/leave/me");
}

export function getTeamLeave() {
  return apiFetch<LeaveRequest[]>("/api/leave/team");
}

export function decideLeave(id: string, status: "approved" | "rejected") {
  return apiFetch<LeaveRequest>(`/api/leave/${id}/decision`, { method: "PATCH", body: JSON.stringify({ status }) });
}
