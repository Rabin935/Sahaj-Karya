import { UserRole } from "@prisma/client";
import type { AccessTokenPayload } from "../lib/jwt";

/** Personal inbox — only the authenticated user may occupy this room. */
export function userRoom(userId: string): string {
  return `user:${userId}`;
}

/** Sector channel — managers/employees of that sector only. */
export function sectorRoom(sectorId: string): string {
  return `sector:${sectorId}`;
}

/**
 * Payroll / HR channel — hr_staff and admin only.
 * Never broadcast payroll status to a public or sector-wide room.
 */
export function hrPayrollRoom(): string {
  return "role:hr_payroll";
}

export function isHrOrAdmin(role: UserRole | string): boolean {
  return role === "hr_staff" || role === "admin";
}

/**
 * Compute the rooms a caller is allowed to occupy.
 * Room membership is decided server-side from JWT claims — never from client join requests.
 */
export function authorizedRoomsFor(user: AccessTokenPayload): string[] {
  const rooms = [userRoom(user.sub)];
  if (user.sectorId) {
    rooms.push(sectorRoom(user.sectorId));
  }
  if (isHrOrAdmin(user.role)) {
    rooms.push(hrPayrollRoom());
  }
  return rooms;
}

/** True if `room` is within the caller's authorized set (exact match). */
export function isRoomAuthorizedFor(user: AccessTokenPayload, room: string): boolean {
  return authorizedRoomsFor(user).includes(room);
}
