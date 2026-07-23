import { Router } from "express";
import { prisma } from "../../lib/prisma";
import { asyncHandler, HttpError } from "../../middleware/errorHandler";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { validate } from "../../middleware/validate";
import { recordAudit } from "../../lib/audit";
import { createSectorSchema, updateSectorSchema } from "./sectors.schemas";

const router = Router();
router.use(requireAuth);

router.get(
  "/",
  asyncHandler(async (_req, res) => {
    const sectors = await prisma.sector.findMany({ orderBy: { name: "asc" } });
    res.json(sectors);
  })
);

router.post(
  "/",
  requireRole(["admin"]),
  validate(createSectorSchema),
  asyncHandler(async (req, res) => {
    const { name, headManagerId } = req.body as { name: string; headManagerId?: string | null };
    const sector = await prisma.sector.create({
      data: {
        name,
        ...(headManagerId !== undefined ? { headManagerId } : {}),
      },
    });
    await recordAudit({ actorId: req.user!.id, action: "CREATE_SECTOR", resourceType: "sector", resourceId: sector.id, ipAddress: req.ip });
    res.status(201).json(sector);
  })
);

router.patch(
  "/:id",
  requireRole(["admin"]),
  validate(updateSectorSchema),
  asyncHandler(async (req, res) => {
    const existing = await prisma.sector.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new HttpError(404, "Sector not found");

    const { name, headManagerId } = req.body as { name?: string; headManagerId?: string | null };
    const sector = await prisma.sector.update({
      where: { id: req.params.id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(headManagerId !== undefined ? { headManagerId } : {}),
      },
    });
    await recordAudit({ actorId: req.user!.id, action: "UPDATE_SECTOR", resourceType: "sector", resourceId: sector.id, ipAddress: req.ip, metadata: { before: existing, after: sector } });
    res.json(sector);
  })
);

export default router;
