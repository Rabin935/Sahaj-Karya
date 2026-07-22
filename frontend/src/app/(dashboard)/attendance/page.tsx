"use client";

import { useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { Clock, LogIn, LogOut } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PageSpinner, Spinner } from "@/components/shared/spinner";
import { EmptyState } from "@/components/shared/empty-state";
import { useHasRole } from "@/components/shared/role-gate";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCheckIn, useCheckOut, useTeamAttendance } from "@/lib/hooks/attendance";
import { ApiError } from "@/lib/api/client";

export default function AttendancePage() {
  const canViewTeam = useHasRole(["manager", "hr_staff", "admin"]);
  const checkIn = useCheckIn();
  const checkOut = useCheckOut();
  const [lastCheckIn, setLastCheckIn] = useState<string | null>(null);
  const [lastCheckOut, setLastCheckOut] = useState<string | null>(null);

  async function handleCheckIn() {
    try {
      const record = await checkIn.mutateAsync();
      setLastCheckIn(record.checkIn);
      toast.success("Checked in for today");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Check-in failed");
    }
  }

  async function handleCheckOut() {
    try {
      const record = await checkOut.mutateAsync();
      setLastCheckOut(record.checkOut);
      toast.success("Checked out for today");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Check-out failed");
    }
  }

  return (
    <div className="grid gap-6">
      <PageHeader title="Attendance" description="Log your daily check-in and check-out." />

      <Card>
        <CardHeader>
          <CardTitle>Today</CardTitle>
          <CardDescription>{format(new Date(), "EEEE, MMMM d, yyyy")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex flex-1 gap-3">
            <Button onClick={handleCheckIn} disabled={checkIn.isPending}>
              {checkIn.isPending ? <Spinner /> : <LogIn className="size-4" />}
              Check in
            </Button>
            <Button variant="outline" onClick={handleCheckOut} disabled={checkOut.isPending}>
              {checkOut.isPending ? <Spinner /> : <LogOut className="size-4" />}
              Check out
            </Button>
          </div>
          <div className="flex gap-6 text-sm text-muted-foreground">
            {lastCheckIn ? (
              <span>
                Checked in <span className="font-medium text-foreground">{format(new Date(lastCheckIn), "HH:mm")}</span>
              </span>
            ) : null}
            {lastCheckOut ? (
              <span>
                Checked out <span className="font-medium text-foreground">{format(new Date(lastCheckOut), "HH:mm")}</span>
              </span>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {canViewTeam ? <TeamAttendanceTable /> : null}
    </div>
  );
}

function TeamAttendanceTable() {
  const { data, isLoading } = useTeamAttendance();

  if (isLoading) return <PageSpinner />;
  if (!data?.length) return <EmptyState icon={Clock} title="No attendance records yet" />;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Team attendance</CardTitle>
        <CardDescription>Most recent 200 records.</CardDescription>
      </CardHeader>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Date</TableHead>
            <TableHead>Employee</TableHead>
            <TableHead>Check-in</TableHead>
            <TableHead>Check-out</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((a) => (
            <TableRow key={a.id}>
              <TableCell>{format(new Date(a.date), "MMM d, yyyy")}</TableCell>
              <TableCell className="font-medium">{a.employee?.fullName ?? "—"}</TableCell>
              <TableCell className="text-muted-foreground">{a.checkIn ? format(new Date(a.checkIn), "HH:mm") : "—"}</TableCell>
              <TableCell className="text-muted-foreground">{a.checkOut ? format(new Date(a.checkOut), "HH:mm") : "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
