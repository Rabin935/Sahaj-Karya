import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "@/lib/api/employees";
import type { ListEmployeesParams, CreateEmployeeInput } from "@/lib/api/employees";
import type { EmploymentStatus } from "@/lib/api/types";

export function useEmployees(params: ListEmployeesParams = {}, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: ["employees", params], queryFn: () => api.listEmployees(params), enabled: options.enabled ?? true });
}

export function useMyProfile() {
  return useQuery({ queryKey: ["employees", "me"], queryFn: api.getMyProfile });
}

export function useEmployee(id: string | undefined) {
  return useQuery({ queryKey: ["employees", id], queryFn: () => api.getEmployee(id as string), enabled: Boolean(id) });
}

export function useUpdateMyProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { phone?: string }) => api.updateMyProfile(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["employees", "me"] }),
  });
}

export function useUploadMyAvatar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => api.uploadMyAvatar(file),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["employees", "me"] }),
  });
}

export function useCreateEmployee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateEmployeeInput) => api.createEmployee(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["employees"] }),
  });
}

export function useUpdateEmployee(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Partial<CreateEmployeeInput & { employmentStatus: EmploymentStatus }>) => api.updateEmployee(id, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["employees"] });
      qc.invalidateQueries({ queryKey: ["employees", id] });
    },
  });
}

export function useDeactivateEmployee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deactivateEmployee(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["employees"] }),
  });
}
