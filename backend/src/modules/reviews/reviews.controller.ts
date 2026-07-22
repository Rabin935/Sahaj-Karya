import { Request, Response } from "../../types/http";
import { prisma } from "../../lib/prisma";
import { HttpError } from "../../middleware/errorHandler";
import { recordAudit, AuditActions } from "../../lib/audit";
import { sanitizePlainText } from "../../lib/sanitize";

export async function createReview(req: Request, res: Response) {
  const { employeeId, period, rating, comments } = req.body as { employeeId: string; period: string; rating: number; comments?: string };

  const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
  if (!employee) throw new HttpError(404, "Employee not found");

  if (req.user!.role === "manager" && employee.sectorId !== req.user!.sectorId) {
    throw new HttpError(403, "You can only review employees within your own sector");
  }

  const review = await prisma.performanceReview.create({
    data: {
      employeeId,
      reviewerId: req.user!.id,
      period,
      rating,
      comments: comments ? sanitizePlainText(comments) : undefined,
    },
  });

  await recordAudit({ actorId: req.user!.id, action: AuditActions.CREATE_REVIEW, resourceType: "performance_review", resourceId: review.id, ipAddress: req.ip });

  return res.status(201).json(review);
}

export async function getMyReviews(req: Request, res: Response) {
  if (!req.user!.employeeId) throw new HttpError(404, "No employee profile linked to this account");
  const reviews = await prisma.performanceReview.findMany({ where: { employeeId: req.user!.employeeId }, orderBy: { createdAt: "desc" } });
  return res.json(reviews);
}

export async function getEmployeeReviews(req: Request, res: Response) {
  const employee = await prisma.employee.findUnique({ where: { id: req.params.employeeId } });
  if (!employee) throw new HttpError(404, "Employee not found");

  if (req.user!.role === "manager" && employee.sectorId !== req.user!.sectorId) {
    throw new HttpError(403, "You can only view reviews for employees within your own sector");
  }

  const reviews = await prisma.performanceReview.findMany({ where: { employeeId: req.params.employeeId }, orderBy: { createdAt: "desc" } });
  return res.json(reviews);
}
