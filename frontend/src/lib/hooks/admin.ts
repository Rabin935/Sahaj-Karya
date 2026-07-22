import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "@/lib/api/admin";
import type { AuditLogQuery } from "@/lib/api/admin";
import type { Role } from "@/lib/api/types";

export function useAuditLogs(params: AuditLogQuery = {}, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: ["admin", "audit-logs", params], queryFn: () => api.getAuditLogs(params), enabled: options.enabled ?? true });
}

export function useAdminConfig() {
  return useQuery({ queryKey: ["admin", "config"], queryFn: api.getConfig });
}

export function useUpdateUserRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, role, stepUpToken }: { userId: string; role: Role; stepUpToken: string }) => api.updateUserRole(userId, role, stepUpToken),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["employees"] }),
  });
}
