import { Router } from "express";
import { asyncHandler } from "../../middleware/errorHandler";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { validate } from "../../middleware/validate";
import { createReviewSchema } from "./reviews.schemas";
import * as reviewsController from "./reviews.controller";

const router = Router();
router.use(requireAuth);

router.post("/", requireRole(["manager", "hr_staff", "admin"]), validate(createReviewSchema), asyncHandler(reviewsController.createReview));
router.get("/me", asyncHandler(reviewsController.getMyReviews));
router.get("/:employeeId", requireRole(["manager", "hr_staff", "admin"]), asyncHandler(reviewsController.getEmployeeReviews));

export default router;
