import { apiFetch } from "./client";
import type { Employee, Paginated, Role, EmploymentStatus } from "./types";

export interface ListEmployeesParams {
  sectorId?: string;
  status?: EmploymentStatus;
  search?: string;
  page?: number;
  pageSize?: number;
}

export function listEmployees(params: ListEmployeesParams = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== "" && qs.set(k, String(v)));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiFetch<Paginated<Employee>>(`/api/employees${suffix}`);
}

export function getMyProfile() {
  return apiFetch<Employee>("/api/employees/me");
}

export function updateMyProfile(input: { phone?: string }) {
  return apiFetch<Employee>("/api/employees/me", { method: "PATCH", body: JSON.stringify(input) });
}

export function uploadMyAvatar(file: File) {
  const body = new FormData();
  body.append("file", file);
  return apiFetch<Employee>("/api/employees/me/avatar", { method: "POST", body });
}

export function getEmployee(id: string) {
  return apiFetch<Employee>(`/api/employees/${id}`);
}

export interface CreateEmployeeInput {
  fullName: string;
  email: string;
  password: string;
  role: Role;
  nationalId: string;
  bankAccountNo: string;
  sectorId: string;
  managerId?: string | null;
  position: string;
  dateJoined: string;
  phone?: string;
}

export function createEmployee(input: CreateEmployeeInput) {
  return apiFetch<Employee>("/api/employees", { method: "POST", body: JSON.stringify(input) });
}

export function updateEmployee(id: string, input: Partial<CreateEmployeeInput & { employmentStatus: EmploymentStatus }>) {
  return apiFetch<Employee>(`/api/employees/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function deactivateEmployee(id: string) {
  return apiFetch<void>(`/api/employees/${id}`, { method: "DELETE" });
}
