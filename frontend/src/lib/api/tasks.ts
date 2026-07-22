import { apiFetch } from "./client";
import type { Task, TaskPriority, SubmissionReviewStatus } from "./types";

export function createTask(input: { title: string; description?: string; assignedTo: string; priority: TaskPriority; deadline?: string }) {
  return apiFetch<Task>("/api/tasks", { method: "POST", body: JSON.stringify(input) });
}

export function getMyTasks() {
  return apiFetch<Task[]>("/api/tasks/me");
}

export function getSectorTasks() {
  return apiFetch<Task[]>("/api/tasks/sector");
}

export function submitTask(taskId: string, notes: string, file?: File | null) {
  const form = new FormData();
  if (notes) form.set("notes", notes);
  if (file) form.set("file", file);
  return apiFetch(`/api/tasks/${taskId}/submissions`, { method: "POST", body: form });
}

export function reviewSubmission(taskId: string, subId: string, input: { reviewStatus: SubmissionReviewStatus; reviewComment?: string }) {
  return apiFetch(`/api/tasks/${taskId}/submissions/${subId}/review`, { method: "PATCH", body: JSON.stringify(input) });
}

/** The submission file route requires the caller's Bearer token, so it can't be a plain <a href> — fetch as a blob and open that instead. */
export async function openSubmissionFile(taskId: string, subId: string) {
  const res = await apiFetch<Response>(`/api/tasks/${taskId}/submissions/${subId}/file`, { raw: true });
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  window.open(blobUrl, "_blank", "noopener,noreferrer");
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}
