"use client";

import { useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { toast } from "sonner";
import { Banknote, ChevronDown, ExternalLink, FileText, History, RefreshCw, ShieldAlert } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PageSpinner, Spinner } from "@/components/shared/spinner";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { useHasRole } from "@/components/shared/role-gate";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useAuth } from "@/components/providers/auth-provider";
import { useStepUp } from "@/components/providers/step-up-provider";
import { useMyPayroll, useOverview, useBatches, useApproveBatch } from "@/lib/hooks/payroll";
import { useDocuments, openDocument } from "@/lib/hooks/documents";
import { formatCurrency } from "@/lib/utils";
import { ApiError } from "@/lib/api/client";
import { PayDialog, type PayDialogTarget } from "@/components/payroll/pay-dialog";
import type { PayrollOverviewRow } from "@/lib/api/types";

export default function PayrollPage() {
  const isHrOrAdmin = useHasRole(["hr_staff", "admin"]);
  return (
    <div className="grid gap-6">
      <PageHeader title="Payroll" description={isHrOrAdmin ? "Pay employees and managers for the current period." : "Your salary history and payslips."} />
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
  const [period, setPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const { data: overview, isLoading } = useOverview(period);
  const { data: batches } = useBatches();
  const { user } = useAuth();
  const { requestStepUp } = useStepUp();
  const approveBatch = useApproveBatch();
  const [payTarget, setPayTarget] = useState<PayDialogTarget | null>(null);

  const allRows = overview ? [...overview.managers, ...overview.employees] : [];
  const pendingCount = allRows.filter((r) => r.baseSalary !== null && r.currentStatus !== "success").length;

  // Maker-checker: a fresh period's batch starts as "draft" and needs a
  // *different* HR/Admin to approve it before any payment can be disbursed —
  // the same user who first touched this period (by clicking Pay, which
  // creates the batch as a side effect) cannot approve their own period.
  const currentBatch = batches?.find((b) => b.period === period);
  const needsApproval = currentBatch?.status === "draft";
  const canSelfApprove = currentBatch?.runBy === user?.id;

  async function handleApprovePeriod() {
    if (!currentBatch) return;
    try {
      const stepUpToken = await requestStepUp(`Approving payroll for ${period} — a different HR/Admin must disburse it afterward.`);
      await approveBatch.mutateAsync({ id: currentBatch.id, stepUpToken });
      toast.success(`Payroll period ${period} approved. Payments can now be processed.`);
    } catch (err) {
      if (err instanceof ApiError) toast.error(err.message);
    }
  }

  return (
    <div className="grid gap-6">
      {needsApproval ? (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardContent className="flex flex-wrap items-center gap-3 py-4">
            <ShieldAlert className="size-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">Payroll for {period} needs approval</p>
              <p className="text-sm text-muted-foreground">
                {canSelfApprove
                  ? "You created this period's payroll batch, so you cannot approve it yourself — a different HR/Admin must."
                  : "A different HR/Admin must approve this period before any payment can be processed (maker-checker: the same person cannot both request and approve a payout)."}
              </p>
            </div>
            {!canSelfApprove ? (
              <Button size="sm" variant="outline" onClick={handleApprovePeriod} disabled={approveBatch.isPending}>
                {approveBatch.isPending ? <Spinner /> : null}
                Approve this period
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="w-40" />
        <Button
          size="sm"
          onClick={() => setPayTarget({ mode: "bulk", count: pendingCount })}
          disabled={!overview || pendingCount === 0}
        >
          Pay All Pending{pendingCount ? ` (${pendingCount})` : ""}
        </Button>
        <Link href="/payroll/history" className="ml-auto">
          <Button size="sm" variant="outline">
            <History className="size-4" /> Payment History
          </Button>
        </Link>
      </div>

      {isLoading ? (
        <PageSpinner />
      ) : !overview ? (
        <EmptyState icon={Banknote} title="Unable to load payroll overview" />
      ) : (
        <>
          <PayrollSection title="Managers" rows={overview.managers} onPay={setPayTarget} />
          <PayrollSection title="Employees" rows={overview.employees} onPay={setPayTarget} />
        </>
      )}

      <PayDialog target={payTarget} period={period} onOpenChange={(o) => !o && setPayTarget(null)} />
    </div>
  );
}

function PayrollSection({
  title,
  rows,
  onPay,
}: {
  title: string;
  rows: PayrollOverviewRow[];
  onPay: (target: PayDialogTarget) => void;
}) {
  return (
    <Card className="p-0">
      <Collapsible defaultOpen>
        <CollapsibleTrigger className="px-4 py-3">
          <span className="font-medium">
            {title} ({rows.length})
          </span>
          <ChevronDown className="size-4 text-muted-foreground" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          {rows.length === 0 ? (
            <div className="px-4 pb-4">
              <EmptyState icon={Banknote} title={`No ${title.toLowerCase()}`} />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Sector</TableHead>
                  <TableHead>Base Salary</TableHead>
                  <TableHead>Last Paid</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.employeeId}>
                    <TableCell className="font-medium">{r.fullName}</TableCell>
                    <TableCell className="text-muted-foreground">{r.sectorName}</TableCell>
                    <TableCell className="tabular-nums">{formatCurrency(r.baseSalary)}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {r.lastPaidAt ? format(new Date(r.lastPaidAt), "MMM d, yyyy") : "—"}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={r.currentStatus} />
                    </TableCell>
                    <TableCell className="text-right">
                      {r.baseSalary === null ? (
                        <span className="text-xs text-muted-foreground">No salary record</span>
                      ) : r.currentStatus === "success" ? null : r.currentStatus === "failed" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => onPay({ mode: "single", employeeId: r.employeeId, employeeName: r.fullName })}
                        >
                          <RefreshCw className="size-4" /> Retry
                        </Button>
                      ) : (
                        <Button size="sm" onClick={() => onPay({ mode: "single", employeeId: r.employeeId, employeeName: r.fullName })}>
                          Pay
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CollapsibleContent>
      </Collapsible>
    </Card>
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
