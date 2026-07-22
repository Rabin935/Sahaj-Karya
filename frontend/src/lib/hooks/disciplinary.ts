import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "@/lib/api/disciplinary";
import type { DisciplinaryStatus } from "@/lib/api/types";

export function useCasesForEmployee(employeeId: string | undefined) {
  return useQuery({ queryKey: ["disciplinary", employeeId], queryFn: () => api.getCasesForEmployee(employeeId as string), enabled: Boolean(employeeId) });
}

export function useFileCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { employeeId: string; category: string; description: string }) => api.fileCase(input),
    onSuccess: (created) => qc.invalidateQueries({ queryKey: ["disciplinary", created.employeeId] }),
  });
}

export function useUpdateCase(employeeId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: { status?: DisciplinaryStatus; category?: string } }) => api.updateCase(id, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["disciplinary", employeeId] }),
  });
}
