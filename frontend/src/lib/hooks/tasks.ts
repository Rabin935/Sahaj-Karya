import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "@/lib/api/tasks";
import type { TaskPriority, SubmissionReviewStatus } from "@/lib/api/types";

export function useMyTasks() {
  return useQuery({ queryKey: ["tasks", "me"], queryFn: api.getMyTasks });
}

export function useSectorTasks(options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: ["tasks", "sector"], queryFn: api.getSectorTasks, enabled: options.enabled ?? true });
}

export function useCreateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { title: string; description?: string; assignedTo: string; priority: TaskPriority; deadline?: string }) => api.createTask(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks", "sector"] }),
  });
}

export function useSubmitTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, notes, file }: { taskId: string; notes: string; file?: File | null }) => api.submitTask(taskId, notes, file),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks", "me"] }),
  });
}

export function useReviewSubmission() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, subId, input }: { taskId: string; subId: string; input: { reviewStatus: SubmissionReviewStatus; reviewComment?: string } }) =>
      api.reviewSubmission(taskId, subId, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks", "sector"] }),
  });
}

export { openSubmissionFile } from "@/lib/api/tasks";
