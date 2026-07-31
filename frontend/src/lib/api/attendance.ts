import { apiFetch } from "./client";
import type { Attendance } from "./types";

export function getMyAttendance() {
  return apiFetch<Attendance | null>("/api/attendance/me");
}

export function checkIn() {
  return apiFetch<Attendance>("/api/attendance/check-in", { method: "POST" });
}

export function checkOut() {
  return apiFetch<Attendance>("/api/attendance/check-out", { method: "POST" });
}

export function getTeamAttendance() {
  return apiFetch<Attendance[]>("/api/attendance/team");
}
