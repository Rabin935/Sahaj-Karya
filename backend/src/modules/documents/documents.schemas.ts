import { z } from "zod";
import { strictObject } from "../../lib/strictSchema";

export const uploadDocumentSchema = strictObject({
  employeeId: z.string().uuid().optional(),
  docType: z.enum(["id_proof", "contract", "certificate", "payslip"]),
});

export const listDocumentsQuerySchema = strictObject({
  employeeId: z.string().uuid().optional(),
  docType: z.enum(["id_proof", "contract", "certificate", "payslip"]).optional(),
  isVerified: z.coerce.boolean().optional(),
});
