import { apiFetch } from "./client";
import type { PayrollBatch, PayrollRecord, PayrollTransaction } from "./types";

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
