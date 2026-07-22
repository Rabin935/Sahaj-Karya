import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "@/lib/api/sectors";

export function useSectors() {
  return useQuery({ queryKey: ["sectors"], queryFn: api.listSectors });
}

export function useCreateSector() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; headManagerId?: string | null }) => api.createSector(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sectors"] }),
  });
}

export function useUpdateSector() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: { name?: string; headManagerId?: string | null } }) => api.updateSector(id, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sectors"] }),
  });
}
