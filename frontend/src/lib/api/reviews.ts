import { apiFetch } from "./client";
import type { PerformanceReview } from "./types";

export function createReview(input: { employeeId: string; period: string; rating: number; comments?: string }) {
  return apiFetch<PerformanceReview>("/api/reviews", { method: "POST", body: JSON.stringify(input) });
}

export function getMyReviews() {
  return apiFetch<PerformanceReview[]>("/api/reviews/me");
}

export function getEmployeeReviews(employeeId: string) {
  return apiFetch<PerformanceReview[]>(`/api/reviews/${employeeId}`);
}
