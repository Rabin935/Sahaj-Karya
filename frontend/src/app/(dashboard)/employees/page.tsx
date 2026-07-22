"use client";

import { useState } from "react";
import Link from "next/link";
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value";
import { Search, Users, ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { PageSpinner } from "@/components/shared/spinner";
import { StatusBadge } from "@/components/shared/status-badge";
import { RoleGate } from "@/components/shared/role-gate";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { CreateEmployeeDialog } from "@/components/employees/create-employee-dialog";
import { useEmployees } from "@/lib/hooks/employees";
import { useSectors } from "@/lib/hooks/sectors";
import { ROLE_LABELS } from "@/lib/nav-config";
import type { EmploymentStatus } from "@/lib/api/types";
import { RequireRole } from "@/components/shared/require-role";

function initials(name: string) {
  return name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
}

export default function EmployeesPage() {
  return (
    <RequireRole allow={["manager", "hr_staff", "admin"]}>
      <EmployeesPageContent />
    </RequireRole>
  );
}

function EmployeesPageContent() {
  const [search, setSearch] = useState("");
  const [sectorId, setSectorId] = useState<string>("all");
  const [status, setStatus] = useState<string>("all");
  const [page, setPage] = useState(1);
  const debouncedSearch = useDebouncedValue(search, 350);

  const { data: sectors } = useSectors();
  const { data, isLoading } = useEmployees({
    search: debouncedSearch || undefined,
    sectorId: sectorId === "all" ? undefined : sectorId,
    status: status === "all" ? undefined : (status as EmploymentStatus),
    page,
    pageSize: 20,
  });

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Employees"
        description={data ? `${data.total} employee${data.total === 1 ? "" : "s"} across the company` : undefined}
        actions={
          <RoleGate allow={["hr_staff", "admin"]}>
            <CreateEmployeeDialog />
          </RoleGate>
        }
      />

      <Card>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by name…"
              className="pl-8"
            />
          </div>
          <Select
            value={sectorId}
            onValueChange={(v) => {
              setSectorId(v as string);
              setPage(1);
            }}
            items={{ all: "All sectors", ...Object.fromEntries((sectors ?? []).map((s) => [s.id, s.name])) }}
          >
            <SelectTrigger className="w-full sm:w-48">
              <SelectValue placeholder="All sectors" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All sectors</SelectItem>
              {sectors?.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v as string);
              setPage(1);
            }}
            items={{ all: "All statuses", active: "Active", on_leave: "On leave", terminated: "Terminated" }}
          >
            <SelectTrigger className="w-full sm:w-40">
              <SelectValue placeholder="All statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="on_leave">On leave</SelectItem>
              <SelectItem value="terminated">Terminated</SelectItem>
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      {isLoading ? (
        <PageSpinner />
      ) : !data?.data.length ? (
        <EmptyState icon={Users} title="No employees found" description="Try adjusting your search or filters." />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Employee</TableHead>
                <TableHead>Position</TableHead>
                <TableHead>Sector</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.data.map((emp) => (
                <TableRow key={emp.id} className="cursor-pointer">
                  <TableCell>
                    <Link href={`/employees/${emp.id}`} className="flex items-center gap-2.5">
                      <Avatar className="size-7">
                        <AvatarFallback className="text-xs">{initials(emp.fullName)}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate font-medium">{emp.fullName}</p>
                        {emp.email ? <p className="truncate text-xs text-muted-foreground">{emp.email}</p> : null}
                      </div>
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{emp.position}</TableCell>
                  <TableCell className="text-muted-foreground">{sectors?.find((s) => s.id === emp.sectorId)?.name ?? "—"}</TableCell>
                  <TableCell>{emp.role ? <Badge variant="outline">{ROLE_LABELS[emp.role]}</Badge> : "—"}</TableCell>
                  <TableCell>
                    <StatusBadge status={emp.employmentStatus} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          {totalPages > 1 ? (
            <div className="flex items-center justify-between border-t px-4 py-3">
              <p className="text-sm text-muted-foreground">
                Page {page} of {totalPages}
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
