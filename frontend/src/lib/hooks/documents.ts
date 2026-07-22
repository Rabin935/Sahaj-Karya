import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "@/lib/api/documents";
import type { ListDocumentsParams } from "@/lib/api/documents";
import type { DocType } from "@/lib/api/types";

export function useDocuments(params: ListDocumentsParams = {}) {
  return useQuery({ queryKey: ["documents", params], queryFn: () => api.listDocuments(params) });
}

export function useUploadDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, docType, employeeId }: { file: File; docType: DocType; employeeId?: string }) => api.uploadDocument(file, docType, employeeId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["documents"] }),
  });
}

export function useVerifyDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.verifyDocument(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["documents"] }),
  });
}

export { openDocument } from "@/lib/api/documents";
