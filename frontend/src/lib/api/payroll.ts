import { apiFetch } from "./client";
import type {
  Paginated,
  PayAllResult,
  PayPreview,
  PayResult,
  PayrollBatch,
  PayrollOverviewResponse,
  PayrollRecord,
  PayrollTransaction,
  TransactionHistoryParams,
  TransactionHistoryRow,
} from "./types";

export function getMyPayroll() {
  return apiFetch<{ records: PayrollRecord[]; transactions: PayrollTransaction[] }>("/api/payroll/me");
}

export function getEmployeeSalary(employeeId: string) {
  return apiFetch<{ records: PayrollRecord[] }>(`/api/payroll/${employeeId}`);
}

export function updateSalary(
  employeeId: string,
  input: { baseSalary: number; allowances: number; taxBracket: string; effectiveFrom?: string }
) {
  return apiFetch<PayrollRecord>(`/api/payroll/${employeeId}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function createBatch(period: string, stepUpToken: string) {
  return apiFetch<PayrollBatch>("/api/payroll/batches", {
    method: "POST",
    body: JSON.stringify({ period }),
    stepUpToken,
  });
}

export function getBatch(id: string) {
  return apiFetch<PayrollBatch>(`/api/payroll/batches/${id}`);
}

export function listBatches() {
  return apiFetch<(PayrollBatch & { _count: { transactions: number } })[]>("/api/payroll/batches");
}

export function approveBatch(id: string, stepUpToken: string) {
  return apiFetch<PayrollBatch>(`/api/payroll/batches/${id}/approve`, { method: "POST", stepUpToken });
}

export function disburseBatch(id: string, stepUpToken: string) {
  return apiFetch<PayrollBatch>(`/api/payroll/batches/${id}/disburse`, { method: "POST", stepUpToken });
}

export function getTransaction(id: string) {
  return apiFetch<PayrollTransaction>(`/api/payroll/transactions/${id}`);
}

export function getOverview(period: string) {
  return apiFetch<PayrollOverviewResponse>(`/api/payroll/overview?period=${encodeURIComponent(period)}`);
}

export function previewPay(employeeId: string, period: string) {
  return apiFetch<PayPreview>(
    `/api/payroll/preview?employeeId=${encodeURIComponent(employeeId)}&period=${encodeURIComponent(period)}`
  );
}

export function pay(employeeId: string, period: string, stepUpToken: string) {
  return apiFetch<PayResult>("/api/payroll/pay", {
    method: "POST",
    body: JSON.stringify({ employeeId, period }),
    stepUpToken,
  });
}

export function payAll(period: string, stepUpToken: string) {
  return apiFetch<PayAllResult>("/api/payroll/pay-all", {
    method: "POST",
    body: JSON.stringify({ period }),
    stepUpToken,
  });
}

export function getTransactionHistory(params: TransactionHistoryParams) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== "") qs.set(key, String(value));
  });
  return apiFetch<Paginated<TransactionHistoryRow>>(`/api/payroll/transactions?${qs.toString()}`);
}
