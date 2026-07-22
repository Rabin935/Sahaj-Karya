import { apiFetch } from "./client";
import type { DisciplinaryCase, DisciplinaryStatus } from "./types";

export function fileCase(input: { employeeId: string; category: string; description: string }) {
  return apiFetch<DisciplinaryCase>("/api/disciplinary", { method: "POST", body: JSON.stringify(input) });
}

export function getCasesForEmployee(employeeId: string) {
  return apiFetch<DisciplinaryCase[]>(`/api/disciplinary/${employeeId}`);
}

export function updateCase(id: string, input: { status?: DisciplinaryStatus; category?: string }) {
  return apiFetch<DisciplinaryCase>(`/api/disciplinary/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}
