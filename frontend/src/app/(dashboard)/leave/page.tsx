"use client";

import { useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { CalendarClock, Plus, Check, X } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PageSpinner, Spinner } from "@/components/shared/spinner";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { useHasRole } from "@/components/shared/role-gate";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useMyLeave, useTeamLeave, useCreateLeaveRequest, useDecideLeave } from "@/lib/hooks/leave";
import { ApiError } from "@/lib/api/client";
import type { LeaveType } from "@/lib/api/types";

export default function LeavePage() {
  const canApprove = useHasRole(["manager", "hr_staff", "admin"]);

  return (
    <div className="grid gap-6">
      <PageHeader title="Leave" description="Request time off and track approval status." actions={<RequestLeaveDialog />} />

      {canApprove ? (
        <Tabs defaultValue="mine">
          <TabsList>
            <TabsTrigger value="mine">My requests</TabsTrigger>
            <TabsTrigger value="team">Team requests</TabsTrigger>
          </TabsList>
          <TabsContent value="mine" className="mt-4">
            <MyLeaveList />
          </TabsContent>
          <TabsContent value="team" className="mt-4">
            <TeamLeaveList />
          </TabsContent>
        </Tabs>
      ) : (
        <MyLeaveList />
      )}
    </div>
  );
}

function MyLeaveList() {
  const { data, isLoading } = useMyLeave();
  if (isLoading) return <PageSpinner />;
  if (!data?.length) return <EmptyState icon={CalendarClock} title="No leave requests yet" description="Submit a request to see it here." />;

  return (
    <Card>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Type</TableHead>
            <TableHead>Dates</TableHead>
            <TableHead>Reason</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((l) => (
            <TableRow key={l.id}>
              <TableCell className="capitalize">{l.type}</TableCell>
              <TableCell className="text-muted-foreground">
                {format(new Date(l.startDate), "MMM d")} – {format(new Date(l.endDate), "MMM d, yyyy")}
              </TableCell>
              <TableCell className="max-w-64 truncate text-muted-foreground">{l.reason ?? "—"}</TableCell>
              <TableCell>
                <StatusBadge status={l.status} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}

function TeamLeaveList() {
  const { data, isLoading } = useTeamLeave();
  const decideLeave = useDecideLeave();

  if (isLoading) return <PageSpinner />;
  if (!data?.length) return <EmptyState icon={CalendarClock} title="No team leave requests" />;

  async function decide(id: string, status: "approved" | "rejected") {
    try {
      await decideLeave.mutateAsync({ id, status });
      toast.success(`Request ${status}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to update request");
    }
  }

  return (
    <Card>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Employee</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Dates</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((l) => (
            <TableRow key={l.id}>
              <TableCell className="font-medium">{l.employee?.fullName ?? "—"}</TableCell>
              <TableCell className="capitalize">{l.type}</TableCell>
              <TableCell className="text-muted-foreground">
                {format(new Date(l.startDate), "MMM d")} – {format(new Date(l.endDate), "MMM d, yyyy")}
              </TableCell>
              <TableCell>
                <StatusBadge status={l.status} />
              </TableCell>
              <TableCell className="text-right">
                {l.status === "pending" ? (
                  <div className="flex justify-end gap-1.5">
                    <Button size="icon-sm" variant="outline" onClick={() => decide(l.id, "approved")} disabled={decideLeave.isPending}>
                      <Check className="size-4" />
                    </Button>
                    <Button size="icon-sm" variant="destructive" onClick={() => decide(l.id, "rejected")} disabled={decideLeave.isPending}>
                      <X className="size-4" />
                    </Button>
                  </div>
                ) : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}

function RequestLeaveDialog() {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<LeaveType>("annual");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [reason, setReason] = useState("");
  const createLeave = useCreateLeaveRequest();

  async function handleSubmit() {
    try {
      await createLeave.mutateAsync({ type, startDate, endDate, reason: reason || undefined });
      toast.success("Leave request submitted");
      setOpen(false);
      setStartDate("");
      setEndDate("");
      setReason("");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to submit request");
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" />}>
        <Plus className="size-4" /> Request leave
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request leave</DialogTitle>
          <DialogDescription>Your manager or HR will review this request.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Type</Label>
            <Select value={type} onValueChange={(v) => setType(v as LeaveType)} items={{ annual: "Annual", sick: "Sick", unpaid: "Unpaid", other: "Other" }}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="annual">Annual</SelectItem>
                <SelectItem value="sick">Sick</SelectItem>
                <SelectItem value="unpaid">Unpaid</SelectItem>
                <SelectItem value="other">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label>Start date</Label>
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>End date</Label>
              <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} min={startDate || undefined} />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label>Reason (optional)</Label>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={!startDate || !endDate || createLeave.isPending}>
            {createLeave.isPending ? <Spinner /> : null}
            Submit request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
