"use client";

import { useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { Banknote, Plus, ExternalLink, PlayCircle, CheckCircle2, FileText } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PageSpinner, Spinner } from "@/components/shared/spinner";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { useHasRole } from "@/components/shared/role-gate";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { useAuth } from "@/components/providers/auth-provider";
import { useStepUp } from "@/components/providers/step-up-provider";
import { useMyPayroll, useBatches, useBatch, useCreateBatch, useApproveBatch, useDisburseBatch } from "@/lib/hooks/payroll";
import { useDocuments, openDocument } from "@/lib/hooks/documents";
import { ApiError } from "@/lib/api/client";

export default function PayrollPage() {
  const isHrOrAdmin = useHasRole(["hr_staff", "admin"]);
  return (
    <div className="grid gap-6">
      <PageHeader title="Payroll" description={isHrOrAdmin ? "Run and manage company payroll batches." : "Your salary history and payslips."} />
      {isHrOrAdmin ? <AdminPayrollView /> : <MyPayrollView />}
    </div>
  );
}

function MyPayrollView() {
  const { user } = useAuth();
  const { data, isLoading } = useMyPayroll();
  const { data: payslips } = useDocuments({ employeeId: user?.employeeId ?? undefined, docType: "payslip" });

  if (isLoading) return <PageSpinner />;

  const current = data?.records[0];

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card>
        <CardHeader>
          <CardTitle>Current compensation</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          {current ? (
            <>
              <Row label="Base salary" value={current.baseSalary.toLocaleString()} />
              <Row label="Allowances" value={current.allowances.toLocaleString()} />
              <Row label="Tax bracket" value={`${current.taxBracket}%`} />
              <Row label="Effective from" value={format(new Date(current.effectiveFrom), "MMM d, yyyy")} />
            </>
          ) : (
            <p className="text-muted-foreground">No payroll record configured yet.</p>
          )}
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Payslip history</CardTitle>
          <CardDescription>Disbursements processed via the sandbox payment gateway.</CardDescription>
        </CardHeader>
        <CardContent>
          {data?.transactions.length ? (
            <div className="grid gap-2">
              {data.transactions.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-3 border-b pb-2 text-sm last:border-0">
                  <span className="w-20 shrink-0">{t.batch?.period ?? "—"}</span>
                  <span className="tabular-nums">{Number(t.amount).toLocaleString()}</span>
                  <StatusBadge status={t.status} />
                  <span className="ml-auto shrink-0 truncate text-xs text-muted-foreground">{t.gatewayRefId ?? t.failureReason ?? ""}</span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={Banknote} title="No payroll transactions yet" />
          )}
        </CardContent>
      </Card>

      {payslips?.length ? (
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Payslip documents</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {payslips.map((doc) => (
              <button
                key={doc.id}
                onClick={() => openDocument(doc.id)}
                className="flex items-center gap-2 rounded-lg border p-3 text-left text-sm transition-colors hover:bg-accent"
              >
                <FileText className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{doc.originalName ?? "Payslip"}</span>
                <ExternalLink className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function AdminPayrollView() {
  const { data: batches, isLoading } = useBatches();
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);

  return (
    <div className="grid gap-6">
      <div className="flex justify-end">
        <CreateBatchDialog />
      </div>

      {isLoading ? (
        <PageSpinner />
      ) : !batches?.length ? (
        <EmptyState icon={Banknote} title="No payroll batches yet" description="Create a draft batch for a period to get started." />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Period</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Line items</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {batches.map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="font-medium">{b.period}</TableCell>
                  <TableCell>
                    <StatusBadge status={b.status} />
                  </TableCell>
                  <TableCell className="text-muted-foreground">{b._count.transactions}</TableCell>
                  <TableCell className="text-muted-foreground">{format(new Date(b.createdAt), "MMM d, yyyy")}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="outline" size="sm" onClick={() => setSelectedBatchId(b.id)}>
                      View
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <Sheet open={Boolean(selectedBatchId)} onOpenChange={(o) => !o && setSelectedBatchId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          {selectedBatchId ? <BatchDetail batchId={selectedBatchId} /> : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function CreateBatchDialog() {
  const [open, setOpen] = useState(false);
  const [period, setPeriod] = useState(new Date().toISOString().slice(0, 7));
  const createBatch = useCreateBatch();
  const { requestStepUp } = useStepUp();

  async function handleCreate() {
    try {
      const stepUpToken = await requestStepUp("Creating a payroll batch is a sensitive action and requires re-authentication.");
      await createBatch.mutateAsync({ period, stepUpToken });
      toast.success(`Draft batch created for ${period}`);
      setOpen(false);
    } catch (err) {
      if (err instanceof ApiError) toast.error(err.message);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" />}>
        <Plus className="size-4" /> New batch
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create payroll batch</DialogTitle>
          <DialogDescription>Net pay is calculated server-side from each employee&apos;s salary record and unpaid leave.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label>Period</Label>
          <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={handleCreate} disabled={createBatch.isPending}>
            {createBatch.isPending ? <Spinner /> : null}
            Create draft
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BatchDetail({ batchId }: { batchId: string }) {
  const { data: batch } = useBatch(batchId);
  const approveBatch = useApproveBatch();
  const disburseBatch = useDisburseBatch();
  const { requestStepUp } = useStepUp();

  if (!batch) return <PageSpinner />;

  const total = batch.transactions.reduce((sum, t) => sum + Number(t.amount), 0);

  async function handleApprove() {
    try {
      const stepUpToken = await requestStepUp("Approving a payroll batch locks the calculated amounts.");
      await approveBatch.mutateAsync({ id: batchId, stepUpToken });
      toast.success("Batch approved");
    } catch (err) {
      if (err instanceof ApiError) toast.error(err.message);
    }
  }

  async function handleDisburse() {
    try {
      const stepUpToken = await requestStepUp("Disbursing payroll sends real money via the sandbox gateway.");
      await disburseBatch.mutateAsync({ id: batchId, stepUpToken });
      toast.success("Disbursement started");
    } catch (err) {
      if (err instanceof ApiError) toast.error(err.message);
    }
  }

  return (
    <>
      <SheetHeader>
        <SheetTitle>Batch — {batch.period}</SheetTitle>
        <SheetDescription>
          <StatusBadge status={batch.status} /> <span className="ml-2">{batch.transactions.length} employees · {total.toLocaleString()} total</span>
        </SheetDescription>
      </SheetHeader>

      <div className="flex gap-2 px-4">
        {batch.status === "draft" ? (
          <Button size="sm" onClick={handleApprove} disabled={approveBatch.isPending}>
            {approveBatch.isPending ? <Spinner /> : <CheckCircle2 className="size-4" />}
            Approve
          </Button>
        ) : null}
        {batch.status === "approved" || batch.status === "partial_failure" ? (
          <Button size="sm" onClick={handleDisburse} disabled={disburseBatch.isPending}>
            {disburseBatch.isPending ? <Spinner /> : <PlayCircle className="size-4" />}
            {batch.status === "partial_failure" ? "Retry disbursement" : "Disburse"}
          </Button>
        ) : null}
        {batch.status === "disbursing" ? (
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> Disbursing…
          </span>
        ) : null}
      </div>

      <div className="grid gap-2 overflow-y-auto px-4 pb-4">
        {batch.transactions.map((t) => (
          <div key={t.id} className="flex items-center justify-between gap-2 rounded-lg border p-2.5 text-sm">
            <span className="truncate font-mono text-xs text-muted-foreground">{t.employeeId.slice(0, 8)}</span>
            <span className="tabular-nums">{Number(t.amount).toLocaleString()}</span>
            <StatusBadge status={t.status} />
          </div>
        ))}
      </div>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between border-b pb-2 last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium">{value}</span>
    </div>
  );
}
