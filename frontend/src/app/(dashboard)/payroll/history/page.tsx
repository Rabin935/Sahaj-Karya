"use client";

import { useState } from "react";
import { format } from "date-fns";
import { ScrollText, ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PageSpinner } from "@/components/shared/spinner";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { RequireRole } from "@/components/shared/require-role";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useEmployees } from "@/lib/hooks/employees";
import { useTransactionHistory } from "@/lib/hooks/payroll";
import { formatCurrency } from "@/lib/utils";
import type { TransactionStatus } from "@/lib/api/types";

const STATUS_LABELS: Record<TransactionStatus, string> = {
  pending: "Pending",
  success: "Paid",
  failed: "Failed",
};

export default function PaymentHistoryPage() {
  return (
    <RequireRole allow={["hr_staff", "admin"]}>
      <PaymentHistoryPageContent />
    </RequireRole>
  );
}

function PaymentHistoryPageContent() {
  const [employeeId, setEmployeeId] = useState<string>("all");
  const [status, setStatus] = useState<string>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);

  const { data: employees } = useEmployees({ pageSize: 200 });

  const { data, isLoading } = useTransactionHistory({
    employeeId: employeeId === "all" ? undefined : employeeId,
    status: status === "all" ? undefined : (status as TransactionStatus),
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    page,
    pageSize: 25,
  });

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  function resetToFirstPage() {
    setPage(1);
  }

  return (
    <div className="grid gap-6">
      <PageHeader title="Payment History" description="Permanent, append-only log of every payroll transaction ever processed." />

      <Card>
        <CardContent className="flex flex-wrap items-center gap-2 pt-1">
          <Select
            value={employeeId}
            onValueChange={(v) => {
              setEmployeeId(v ?? "all");
              resetToFirstPage();
            }}
          >
            <SelectTrigger size="sm" className="w-48">
              <SelectValue placeholder="All employees" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All employees</SelectItem>
              {employees?.data.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.fullName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v ?? "all");
              resetToFirstPage();
            }}
          >
            <SelectTrigger size="sm" className="w-36">
              <SelectValue placeholder="All statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {(Object.keys(STATUS_LABELS) as TransactionStatus[]).map((s) => (
                <SelectItem key={s} value={s}>
                  {STATUS_LABELS[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              resetToFirstPage();
            }}
            className="w-40"
            aria-label="From date"
          />
          <Input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              resetToFirstPage();
            }}
            className="w-40"
            aria-label="To date"
          />
        </CardContent>
      </Card>

      {isLoading ? (
        <PageSpinner />
      ) : !data?.data.length ? (
        <EmptyState icon={ScrollText} title="No payment transactions found" />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Employee</TableHead>
                <TableHead>Period</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Gateway Reference</TableHead>
                <TableHead>Processed By</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.data.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{format(new Date(t.createdAt), "MMM d, yyyy HH:mm")}</TableCell>
                  <TableCell className="font-medium">{t.employeeName}</TableCell>
                  <TableCell className="text-muted-foreground">{t.period}</TableCell>
                  <TableCell className="tabular-nums">{formatCurrency(t.amount)}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">{t.gatewayRefId ?? "—"}</TableCell>
                  <TableCell className="text-muted-foreground">{t.processedByEmail ?? "—"}</TableCell>
                  <TableCell>
                    <div className="grid gap-1">
                      <StatusBadge status={t.status} />
                      {t.status === "failed" && t.failureReason ? (
                        <span className="text-xs text-muted-foreground">{t.failureReason}</span>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          {totalPages > 1 ? (
            <div className="flex items-center justify-between border-t px-4 py-3">
              <p className="text-sm text-muted-foreground">
                Page {page} of {totalPages} · {data.total} transactions
              </p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  <ChevronLeft className="size-4" /> Prev
                </Button>
                <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                  Next <ChevronRight className="size-4" />
                </Button>
              </div>
            </div>
          ) : null}
        </Card>
      )}
    </div>
  );
}
