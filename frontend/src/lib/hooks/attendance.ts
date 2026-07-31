import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "@/lib/api/attendance";

export function useTeamAttendance(options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: ["attendance", "team"], queryFn: api.getTeamAttendance, enabled: options.enabled ?? true });
}

export function useMyAttendance() {
  return useQuery({ queryKey: ["attendance", "me"], queryFn: api.getMyAttendance });
}

export function useCheckIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.checkIn,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["attendance"] }),
  });
}

export function useCheckOut() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.checkOut,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["attendance"] }),
  });
}
