import { z } from "zod";

export const uploadDocumentSchema = z.object({
  employeeId: z.string().uuid().optional(),
  docType: z.enum(["id_proof", "contract", "certificate", "payslip"]),
});

export const listDocumentsQuerySchema = z.object({
  employeeId: z.string().uuid().optional(),
  docType: z.enum(["id_proof", "contract", "certificate", "payslip"]).optional(),
  isVerified: z.coerce.boolean().optional(),
});
