"use client";

import Link from "next/link";
import { format } from "date-fns";
import {
  Users,
  Banknote,
  CalendarClock,
  ListChecks,
  Clock,
  ScrollText,
  ArrowRight,
  CheckCircle2,
  LogIn,
  LogOut,
  UserPlus,
  PlayCircle,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { useHasRole } from "@/components/shared/role-gate";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { Spinner } from "@/components/shared/spinner";
import { StatusBadge } from "@/components/shared/status-badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ROLE_LABELS } from "@/lib/nav-config";
import { useMyTasks } from "@/lib/hooks/tasks";
import { useMyLeave, useTeamLeave } from "@/lib/hooks/leave";
import { useMyPayroll } from "@/lib/hooks/payroll";
import { useEmployees } from "@/lib/hooks/employees";
import { useAuditLogs } from "@/lib/hooks/admin";
import { useCheckIn, useCheckOut } from "@/lib/hooks/attendance";
import { toast } from "sonner";
import { ApiError } from "@/lib/api/client";
import { useState } from "react";

export default function DashboardPage() {
  const { user } = useAuth();
  const isManager = useHasRole(["manager"]);
  const isHrOrAdmin = useHasRole(["hr_staff", "admin"]);
  const isAdmin = useHasRole(["admin"]);

  const { data: myTasks, isLoading: tasksLoading } = useMyTasks();
  const { data: myLeave, isLoading: leaveLoading } = useMyLeave();
  const { data: myPayroll, isLoading: payrollLoading } = useMyPayroll();
  const { data: teamLeave } = useTeamLeave({ enabled: isManager || isHrOrAdmin });
  const { data: sectorHeadcount } = useEmployees({ pageSize: 1 }, { enabled: isManager || isHrOrAdmin });
  const { data: recentAudit } = useAuditLogs({ pageSize: 6 }, { enabled: isAdmin });

  const checkIn = useCheckIn();
  const checkOut = useCheckOut();
  const [attendanceState, setAttendanceState] = useState<"idle" | "in" | "out">("idle");

  const pendingTasks = myTasks?.filter((t) => t.status === "pending" || t.status === "in_progress").length ?? 0;
  const pendingLeave = myLeave?.filter((l) => l.status === "pending").length ?? 0;
  const pendingApprovals = teamLeave?.filter((l) => l.status === "pending").length ?? 0;
  const latestPayslip = myPayroll?.transactions.find((t) => t.status === "success");

  async function handleCheckIn() {
    try {
      await checkIn.mutateAsync();
      setAttendanceState("in");
      toast.success("Checked in");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Check-in failed");
    }
  }

  async function handleCheckOut() {
    try {
      await checkOut.mutateAsync();
      setAttendanceState("out");
      toast.success("Checked out");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Check-out failed");
    }
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title={`Welcome back${user ? "" : ""}`}
        description={user ? `${user.email} · ${ROLE_LABELS[user.role]}` : undefined}
        actions={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={handleCheckIn} disabled={checkIn.isPending || attendanceState === "in"}>
              {checkIn.isPending ? <Spinner /> : <LogIn className="size-4" />}
              Check in
            </Button>
            <Button variant="outline" size="sm" onClick={handleCheckOut} disabled={checkOut.isPending || attendanceState !== "in"}>
              {checkOut.isPending ? <Spinner /> : <LogOut className="size-4" />}
              Check out
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="My open tasks"
          value={tasksLoading ? <Spinner /> : pendingTasks}
          icon={ListChecks}
          hint="Pending or in progress"
          accent="#2a78d6"
        />
        <StatCard
          label="My leave requests"
          value={leaveLoading ? <Spinner /> : pendingLeave}
          icon={CalendarClock}
          hint="Awaiting a decision"
          accent="#eda100"
        />
        <StatCard
          label="Latest payslip"
          value={payrollLoading ? <Spinner /> : latestPayslip ? Number(latestPayslip.amount).toLocaleString() : "—"}
          icon={Banknote}
          hint={latestPayslip ? `Period ${latestPayslip.batch?.period ?? ""}` : "No disbursed payslip yet"}
          accent="#008300"
        />
        {isManager || isHrOrAdmin ? (
          <StatCard label="Company headcount" value={sectorHeadcount?.total ?? <Spinner />} icon={Users} hint="Active employee records" accent="#4a3aa7" />
        ) : (
          <StatCard label="Role" value={user ? ROLE_LABELS[user.role] : "—"} icon={Clock} hint="Your access level" accent="#4a3aa7" />
        )}
      </div>

      {isManager || isHrOrAdmin ? (
        <Card>
          <CardHeader>
            <CardTitle>Team leave approvals</CardTitle>
            <CardDescription>{pendingApprovals} request(s) awaiting a decision{isManager ? " in your sector" : ""}.</CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/leave">
              <Button variant="outline" size="sm">
                Review team leave <ArrowRight className="size-4" />
              </Button>
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Quick actions</CardTitle>
            <CardDescription>Jump straight to what you need.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2">
            <QuickLink href="/leave" icon={CalendarClock} label="Request leave" />
            <QuickLink href="/tasks" icon={ListChecks} label="View my tasks" />
            <QuickLink href="/payroll" icon={Banknote} label="View payslips" />
            <QuickLink href="/attendance" icon={Clock} label="Attendance" />
            {isHrOrAdmin ? <QuickLink href="/employees" icon={UserPlus} label="Manage employees" /> : null}
            {isHrOrAdmin ? <QuickLink href="/payroll" icon={PlayCircle} label="Run payroll batch" /> : null}
            {isAdmin ? <QuickLink href="/admin/audit-logs" icon={ScrollText} label="Audit logs" /> : null}
          </CardContent>
        </Card>

        {isAdmin ? (
          <Card>
            <CardHeader>
              <CardTitle>Recent activity</CardTitle>
              <CardDescription>Latest audited actions system-wide.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              {recentAudit?.data.length ? (
                recentAudit.data.map((log) => (
                  <div key={log.id} className="flex items-start justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{log.action.replace(/_/g, " ")}</p>
                      <p className="truncate text-xs text-muted-foreground">{log.actor?.email ?? "system"}</p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">{format(new Date(log.createdAt), "MMM d, HH:mm")}</span>
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">No activity yet.</p>
              )}
              <Link href="/admin/audit-logs" className="text-sm font-medium text-primary hover:underline">
                View all logs →
              </Link>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Security posture</CardTitle>
              <CardDescription>How this platform protects your data.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-2.5 text-sm">
              {["Server-side RBAC on every request", "Field-level encryption for salary & national ID", "Signed, short-lived file URLs", "Full audit trail of sensitive actions"].map((s) => (
                <div key={s} className="flex items-center gap-2 text-muted-foreground">
                  <CheckCircle2 className="size-4 shrink-0 text-[color-mix(in_oklab,#0ca30c,transparent_10%)]" />
                  {s}
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>

      {myPayroll?.transactions.length ? (
        <Card>
          <CardHeader>
            <CardTitle>Recent payroll transactions</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2">
            {myPayroll.transactions.slice(0, 5).map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-2 border-b pb-2 text-sm last:border-0 last:pb-0">
                <span>{t.batch?.period ?? "—"}</span>
                <span className="tabular-nums">{Number(t.amount).toLocaleString()}</span>
                <StatusBadge status={t.status} />
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function QuickLink({ href, icon: Icon, label }: { href: string; icon: typeof Users; label: string }) {
  return (
    <Link
      href={href}
      className="flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors hover:bg-accent"
    >
      <Icon className="size-4 text-muted-foreground" />
      {label}
    </Link>
  );
}
