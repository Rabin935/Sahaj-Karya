import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "@/lib/api/reviews";

export function useMyReviews() {
  return useQuery({ queryKey: ["reviews", "me"], queryFn: api.getMyReviews });
}

export function useEmployeeReviews(employeeId: string | undefined) {
  return useQuery({ queryKey: ["reviews", employeeId], queryFn: () => api.getEmployeeReviews(employeeId as string), enabled: Boolean(employeeId) });
}

export function useCreateReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { employeeId: string; period: string; rating: number; comments?: string }) => api.createReview(input),
    onSuccess: (review) => {
      qc.invalidateQueries({ queryKey: ["reviews", review.employeeId] });
    },
  });
}
