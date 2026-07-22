import { Router } from "express";
import { asyncHandler } from "../../middleware/errorHandler";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { validate } from "../../middleware/validate";
import { upload } from "../../middleware/upload";
import { createTaskSchema, submitTaskSchema, reviewSubmissionSchema } from "./tasks.schemas";
import * as tasksController from "./tasks.controller";

const router = Router();
router.use(requireAuth);

router.post("/", requireRole(["manager"]), validate(createTaskSchema), asyncHandler(tasksController.createTask));
router.get("/me", asyncHandler(tasksController.getMyTasks));
router.get("/sector", requireRole(["manager"]), asyncHandler(tasksController.getSectorTasks));
router.post("/:id/submissions", upload.single("file"), validate(submitTaskSchema), asyncHandler(tasksController.submitTask));
router.get("/:id/submissions/:subId/file", asyncHandler(tasksController.getSubmissionFile));
router.patch("/:id/submissions/:subId/review", requireRole(["manager"]), validate(reviewSubmissionSchema), asyncHandler(tasksController.reviewSubmission));

export default router;
