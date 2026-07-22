"use client";

import { useState } from "react";
import { format } from "date-fns";
import { ScrollText, ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PageSpinner } from "@/components/shared/spinner";
import { EmptyState } from "@/components/shared/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuditLogs } from "@/lib/hooks/admin";
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value";
import { RequireRole } from "@/components/shared/require-role";

export default function AuditLogsPage() {
  return (
    <RequireRole allow={["admin"]}>
      <AuditLogsPageContent />
    </RequireRole>
  );
}

function AuditLogsPageContent() {
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const debouncedAction = useDebouncedValue(action, 350);

  const { data, isLoading } = useAuditLogs({ action: debouncedAction || undefined, page, pageSize: 50 });
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="grid gap-6">
      <PageHeader title="Audit Logs" description="Append-only trail of every sensitive action, system-wide." />

      <Card>
        <CardContent className="pt-1">
          <Input
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setPage(1);
            }}
            placeholder="Filter by action (e.g. RUN_PAYROLL, LOGIN_FAILURE)…"
            className="max-w-sm"
          />
        </CardContent>
      </Card>

      {isLoading ? (
        <PageSpinner />
      ) : !data?.data.length ? (
        <EmptyState icon={ScrollText} title="No audit events found" />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>Actor</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Resource</TableHead>
                <TableHead>IP</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.data.map((log) => (
                <TableRow key={log.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{format(new Date(log.createdAt), "MMM d, HH:mm:ss")}</TableCell>
                  <TableCell>
                    {log.actor ? (
                      <div>
                        <p className="truncate font-medium">{log.actor.email}</p>
                        <p className="text-xs text-muted-foreground">{log.actor.role}</p>
                      </div>
                    ) : (
                      <span className="text-muted-foreground">system</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {log.action}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {log.resourceType}
                    {log.resourceId ? <span className="font-mono text-xs"> · {log.resourceId.slice(0, 8)}</span> : null}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{log.ipAddress ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          {totalPages > 1 ? (
            <div className="flex items-center justify-between border-t px-4 py-3">
              <p className="text-sm text-muted-foreground">
                Page {page} of {totalPages} · {data.total} events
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
