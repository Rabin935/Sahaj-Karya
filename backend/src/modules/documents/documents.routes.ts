import { Router } from "express";
import { asyncHandler } from "../../middleware/errorHandler";
import { requireAuth } from "../../middleware/auth";
import { requireRole, requireOwnershipOrRole } from "../../middleware/rbac";
import { validate } from "../../middleware/validate";
import { upload } from "../../middleware/upload";
import { prisma } from "../../lib/prisma";
import { uploadDocumentSchema, listDocumentsQuerySchema } from "./documents.schemas";
import * as documentsController from "./documents.controller";

const router = Router();
router.use(requireAuth);

router.get("/", validate(listDocumentsQuerySchema, "query"), asyncHandler(documentsController.listDocuments));
router.post("/upload", upload.single("file"), validate(uploadDocumentSchema), asyncHandler(documentsController.uploadDocument));

router.get(
  "/:id/signed-url",
  requireOwnershipOrRole(
    async (req) => {
      const doc = await prisma.document.findUnique({ where: { id: req.params.id } });
      return doc ? { ownerEmployeeId: doc.employeeId } : null;
    },
    ["hr_staff", "admin"],
    { allowManagerBySector: false }
  ),
  asyncHandler(documentsController.getSignedUrl)
);

router.patch("/:id/verify", requireRole(["hr_staff", "admin"]), asyncHandler(documentsController.verifyDocument));

export default router;
