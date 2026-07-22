"use client";

import { useState } from "react";
import { toast } from "sonner";
import { UserCog } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PageSpinner } from "@/components/shared/spinner";
import { EmptyState } from "@/components/shared/empty-state";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useEmployees } from "@/lib/hooks/employees";
import { useUpdateUserRole } from "@/lib/hooks/admin";
import { useStepUp } from "@/components/providers/step-up-provider";
import { ApiError } from "@/lib/api/client";
import { ROLE_LABELS } from "@/lib/nav-config";
import type { Role } from "@/lib/api/types";
import { RequireRole } from "@/components/shared/require-role";

const ROLES: Role[] = ["employee", "manager", "hr_staff", "admin"];

function initials(name: string) {
  return name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
}

export default function AdminUsersPage() {
  return (
    <RequireRole allow={["admin"]}>
      <AdminUsersPageContent />
    </RequireRole>
  );
}

function AdminUsersPageContent() {
  const { data, isLoading } = useEmployees({ pageSize: 100 });
  const updateRole = useUpdateUserRole();
  const { requestStepUp } = useStepUp();
  const [pendingId, setPendingId] = useState<string | null>(null);

  async function handleRoleChange(userId: string, employeeName: string, role: Role) {
    setPendingId(userId);
    try {
      const stepUpToken = await requestStepUp(`Changing ${employeeName}'s role is a sensitive action and requires re-authentication.`);
      await updateRole.mutateAsync({ userId, role, stepUpToken });
      toast.success(`${employeeName} is now ${ROLE_LABELS[role]}`);
    } catch (err) {
      if (err instanceof ApiError) toast.error(err.message);
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className="grid gap-6">
      <PageHeader title="Users & Roles" description="Manage account access levels. Role changes require step-up verification." />

      {isLoading ? (
        <PageSpinner />
      ) : !data?.data.length ? (
        <EmptyState icon={UserCog} title="No users found" />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Role</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.data
                .filter((e) => e.userId)
                .map((e) => (
                  <TableRow key={e.id}>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <Avatar className="size-7">
                          <AvatarFallback className="text-xs">{initials(e.fullName)}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="truncate font-medium">{e.fullName}</p>
                          <p className="truncate text-xs text-muted-foreground">{e.email}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={e.accountActive ? "secondary" : "destructive"}>{e.accountActive ? "Active" : "Disabled"}</Badge>
                    </TableCell>
                    <TableCell>
                      <Select
                        value={e.role ?? undefined}
                        onValueChange={(v) => handleRoleChange(e.userId!, e.fullName, v as Role)}
                        disabled={pendingId === e.userId}
                        items={ROLE_LABELS}
                      >
                        <SelectTrigger size="sm" className="w-36">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {ROLES.map((r) => (
                            <SelectItem key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
