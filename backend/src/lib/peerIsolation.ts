import { Request } from "../types/http";
import { prisma } from "./prisma";
import { HttpError } from "../middleware/errorHandler";

/**
 * HR Staff cannot act on another HR Staff member's record — only Admin can.
 * Shared by every mutation/read path that touches another employee's
 * disciplinary case, profile, or account, so the rule can't drift between
 * modules.
 */
export async function assertNotPeerHrRecord(req: Request, employeeId: string, resourceLabel = "record") {
  if (req.user!.role !== "hr_staff") return; // only HR staff is subject to peer-isolation; admin is exempt

  const targetUser = await prisma.user.findUnique({ where: { employeeId }, select: { role: true } });
  if (targetUser?.role === "hr_staff") {
    throw new HttpError(403, `HR Staff cannot access another HR Staff member's ${resourceLabel}. Admin access required.`);
  }
}
