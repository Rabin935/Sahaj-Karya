-- Maker-checker: record who approved a payroll draft (must differ from run_by).
ALTER TABLE "payroll_batches" ADD COLUMN IF NOT EXISTS "approved_by" TEXT;
