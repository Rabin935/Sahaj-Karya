import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "@/lib/api/payroll";
import type { TransactionHistoryParams } from "@/lib/api/types";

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

export function useOverview(period: string) {
  return useQuery({ queryKey: ["payroll", "overview", period], queryFn: () => api.getOverview(period), enabled: Boolean(period) });
}

export function usePreviewPay(employeeId: string | undefined, period: string, enabled: boolean) {
  return useQuery({
    queryKey: ["payroll", "preview", employeeId, period],
    queryFn: () => api.previewPay(employeeId as string, period),
    enabled: enabled && Boolean(employeeId),
  });
}

export function usePay() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ employeeId, period, stepUpToken }: { employeeId: string; period: string; stepUpToken: string }) =>
      api.pay(employeeId, period, stepUpToken),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["payroll", "overview"] });
      qc.invalidateQueries({ queryKey: ["payroll", "transactions"] });
      // A pay attempt creates/touches the period's batch even when it fails
      // the maker-checker check — refetch so the "needs approval" banner
      // picks up a freshly-created draft batch right away.
      qc.invalidateQueries({ queryKey: ["payroll", "batches"] });
    },
  });
}

export function usePayAll() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ period, stepUpToken }: { period: string; stepUpToken: string }) => api.payAll(period, stepUpToken),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["payroll", "overview"] });
      qc.invalidateQueries({ queryKey: ["payroll", "transactions"] });
      qc.invalidateQueries({ queryKey: ["payroll", "batches"] });
    },
  });
}

export function useTransactionHistory(params: TransactionHistoryParams) {
  return useQuery({
    queryKey: ["payroll", "transactions", params],
    queryFn: () => api.getTransactionHistory(params),
  });
}
