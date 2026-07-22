import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "@/lib/api/leave";
import type { LeaveType } from "@/lib/api/types";

export function useMyLeave() {
  return useQuery({ queryKey: ["leave", "me"], queryFn: api.getMyLeave });
}

export function useTeamLeave(options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: ["leave", "team"], queryFn: api.getTeamLeave, enabled: options.enabled ?? true });
}

export function useCreateLeaveRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { type: LeaveType; startDate: string; endDate: string; reason?: string }) => api.createLeaveRequest(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["leave", "me"] }),
  });
}

export function useDecideLeave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: "approved" | "rejected" }) => api.decideLeave(id, status),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["leave"] }),
  });
}
