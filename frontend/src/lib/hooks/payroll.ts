import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "@/lib/api/payroll";

export function useMyPayroll() {
  return useQuery({ queryKey: ["payroll", "me"], queryFn: api.getMyPayroll });
}

export function useEmployeeSalary(employeeId: string | undefined) {
  return useQuery({ queryKey: ["payroll", "salary", employeeId], queryFn: () => api.getEmployeeSalary(employeeId as string), enabled: Boolean(employeeId) });
}

export function useUpdateSalary(employeeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { baseSalary: number; allowances: number; taxBracket: string; effectiveFrom?: string }) => api.updateSalary(employeeId, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["payroll", "salary", employeeId] }),
  });
}

export function useBatches() {
  return useQuery({ queryKey: ["payroll", "batches"], queryFn: api.listBatches });
}

export function useBatch(id: string | undefined) {
  return useQuery({ queryKey: ["payroll", "batches", id], queryFn: () => api.getBatch(id as string), enabled: Boolean(id), refetchInterval: (q) => (q.state.data?.status === "disbursing" ? 1500 : false) });
}

export function useCreateBatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ period, stepUpToken }: { period: string; stepUpToken: string }) => api.createBatch(period, stepUpToken),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["payroll", "batches"] }),
  });
}

export function useApproveBatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, stepUpToken }: { id: string; stepUpToken: string }) => api.approveBatch(id, stepUpToken),
    onSuccess: (batch) => {
      qc.invalidateQueries({ queryKey: ["payroll", "batches"] });
      qc.invalidateQueries({ queryKey: ["payroll", "batches", batch.id] });
    },
  });
}

export function useDisburseBatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, stepUpToken }: { id: string; stepUpToken: string }) => api.disburseBatch(id, stepUpToken),
    onSuccess: (batch) => {
      qc.invalidateQueries({ queryKey: ["payroll", "batches"] });
      qc.invalidateQueries({ queryKey: ["payroll", "batches", batch.id] });
    },
  });
}
