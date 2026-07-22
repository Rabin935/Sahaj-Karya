"use client";

import { useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { ListChecks, Plus, Paperclip, ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PageSpinner, Spinner } from "@/components/shared/spinner";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { useHasRole } from "@/components/shared/role-gate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useMyTasks, useSectorTasks, useCreateTask, useSubmitTask, useReviewSubmission, openSubmissionFile } from "@/lib/hooks/tasks";
import { useEmployees } from "@/lib/hooks/employees";
import { ApiError } from "@/lib/api/client";
import type { Task, TaskPriority, SubmissionReviewStatus } from "@/lib/api/types";

export default function TasksPage() {
  const isManager = useHasRole(["manager"]);

  return (
    <div className="grid gap-6">
      <PageHeader title="Tasks" description="Deliverables assigned across your sector." actions={isManager ? <AssignTaskDialog /> : undefined} />

      {isManager ? (
        <Tabs defaultValue="sector">
          <TabsList>
            <TabsTrigger value="sector">Sector tasks</TabsTrigger>
            <TabsTrigger value="mine">My tasks</TabsTrigger>
          </TabsList>
          <TabsContent value="sector" className="mt-4">
            <SectorTasksView />
          </TabsContent>
          <TabsContent value="mine" className="mt-4">
            <MyTasksView />
          </TabsContent>
        </Tabs>
      ) : (
        <MyTasksView />
      )}
    </div>
  );
}

function priorityVariant(p: TaskPriority) {
  return p === "high" ? "destructive" : p === "medium" ? "default" : "secondary";
}

function MyTasksView() {
  const { data: tasks, isLoading } = useMyTasks();
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const submitTask = useSubmitTask();
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);

  if (isLoading) return <PageSpinner />;
  if (!tasks?.length) return <EmptyState icon={ListChecks} title="No tasks assigned" description="Assigned tasks will appear here." />;

  async function handleSubmit() {
    if (!activeTask) return;
    try {
      await submitTask.mutateAsync({ taskId: activeTask.id, notes, file });
      toast.success("Deliverable submitted");
      setActiveTask(null);
      setNotes("");
      setFile(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Submission failed");
    }
  }

  return (
    <>
      <div className="grid gap-3">
        {tasks.map((t) => (
          <Card key={t.id}>
            <CardContent className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="font-medium">{t.title}</p>
                  <Badge variant={priorityVariant(t.priority)} className="capitalize">
                    {t.priority}
                  </Badge>
                  <StatusBadge status={t.status} />
                </div>
                {t.description ? <p className="mt-1 truncate text-sm text-muted-foreground">{t.description}</p> : null}
                {t.deadline ? <p className="mt-1 text-xs text-muted-foreground">Due {format(new Date(t.deadline), "MMM d, yyyy")}</p> : null}
              </div>
              <Button variant="outline" size="sm" onClick={() => setActiveTask(t)} disabled={t.status === "approved"} className="shrink-0">
                {t.submissions.length ? "Resubmit" : "Submit deliverable"}
              </Button>
            </CardContent>
            {t.submissions.length ? (
              <CardContent className="grid gap-2 border-t pt-3">
                {t.submissions.map((s) => (
                  <div key={s.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate text-muted-foreground">{s.notes || "No notes"}</span>
                    <StatusBadge status={s.reviewStatus} />
                  </div>
                ))}
              </CardContent>
            ) : null}
          </Card>
        ))}
      </div>

      <Dialog open={Boolean(activeTask)} onOpenChange={(o) => !o && setActiveTask(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Submit deliverable</DialogTitle>
            <DialogDescription>{activeTask?.title}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Notes</Label>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} />
            </div>
            <div className="grid gap-1.5">
              <Label>Attachment (optional)</Label>
              <Input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setActiveTask(null)}>
              Cancel
            </Button>
            <Button onClick={handleSubmit} disabled={submitTask.isPending}>
              {submitTask.isPending ? <Spinner /> : null}
              Submit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SectorTasksView() {
  const { data: tasks, isLoading } = useSectorTasks();
  const [selected, setSelected] = useState<Task | null>(null);

  if (isLoading) return <PageSpinner />;
  if (!tasks?.length) return <EmptyState icon={ListChecks} title="No tasks in your sector yet" />;

  return (
    <>
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Task</TableHead>
              <TableHead>Assigned to</TableHead>
              <TableHead>Priority</TableHead>
              <TableHead>Deadline</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tasks.map((t) => (
              <TableRow key={t.id} className="cursor-pointer" onClick={() => setSelected(t)}>
                <TableCell className="font-medium">{t.title}</TableCell>
                <TableCell className="text-muted-foreground">{t.assignedToEmployee?.fullName ?? "—"}</TableCell>
                <TableCell>
                  <Badge variant={priorityVariant(t.priority)} className="capitalize">
                    {t.priority}
                  </Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">{t.deadline ? format(new Date(t.deadline), "MMM d") : "—"}</TableCell>
                <TableCell>
                  <StatusBadge status={t.status} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <Sheet open={Boolean(selected)} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">{selected ? <TaskReviewDetail task={selected} /> : null}</SheetContent>
      </Sheet>
    </>
  );
}

function TaskReviewDetail({ task }: { task: Task }) {
  const reviewSubmission = useReviewSubmission();
  const [comment, setComment] = useState("");

  async function handleReview(subId: string, reviewStatus: SubmissionReviewStatus) {
    try {
      await reviewSubmission.mutateAsync({ taskId: task.id, subId, input: { reviewStatus, reviewComment: comment || undefined } });
      toast.success("Submission reviewed");
      setComment("");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Review failed");
    }
  }

  return (
    <>
      <SheetHeader>
        <SheetTitle>{task.title}</SheetTitle>
        <SheetDescription>{task.assignedToEmployee?.fullName} · Assigned {format(new Date(task.createdAt), "MMM d, yyyy")}</SheetDescription>
      </SheetHeader>
      <div className="grid gap-4 px-4 pb-4">
        {task.description ? <p className="text-sm text-muted-foreground">{task.description}</p> : null}

        <div className="grid gap-3">
          <p className="text-sm font-medium">Submissions</p>
          {task.submissions.length ? (
            task.submissions.map((s) => (
              <Card key={s.id}>
                <CardContent className="grid gap-2 pt-1 text-sm">
                  <div className="flex items-center justify-between">
                    <StatusBadge status={s.reviewStatus} />
                    {s.fileStorageKey ? (
                      <Button size="xs" variant="outline" onClick={() => openSubmissionFile(task.id, s.id)}>
                        <Paperclip className="size-3.5" /> File <ExternalLink className="size-3" />
                      </Button>
                    ) : null}
                  </div>
                  {s.notes ? <p className="text-muted-foreground">{s.notes}</p> : null}
                  {s.reviewStatus === "pending" ? (
                    <div className="mt-1 grid gap-2">
                      <Textarea placeholder="Review comment (optional)" value={comment} onChange={(e) => setComment(e.target.value)} rows={2} />
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => handleReview(s.id, "approved")} disabled={reviewSubmission.isPending}>
                          Approve
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => handleReview(s.id, "changes_requested")} disabled={reviewSubmission.isPending}>
                          Request changes
                        </Button>
                        <Button size="sm" variant="destructive" onClick={() => handleReview(s.id, "rejected")} disabled={reviewSubmission.isPending}>
                          Reject
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">No submissions yet.</p>
          )}
        </div>
      </div>
    </>
  );
}

function AssignTaskDialog() {
  const [open, setOpen] = useState(false);
  const { data: team } = useEmployees({ pageSize: 100 }, { enabled: open });
  const createTask = useCreateTask();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [deadline, setDeadline] = useState("");

  async function handleCreate() {
    try {
      await createTask.mutateAsync({ title, description: description || undefined, assignedTo, priority, deadline: deadline || undefined });
      toast.success("Task assigned");
      setOpen(false);
      setTitle("");
      setDescription("");
      setAssignedTo("");
      setDeadline("");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to assign task");
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" />}>
        <Plus className="size-4" /> Assign task
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Assign a task</DialogTitle>
          <DialogDescription>Only employees within your sector can be assigned.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Title</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label>Description</Label>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label>Assign to</Label>
              <Select
                value={assignedTo}
                onValueChange={(v) => setAssignedTo(v as string)}
                items={Object.fromEntries((team?.data ?? []).map((e) => [e.id, e.fullName]))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select employee" />
                </SelectTrigger>
                <SelectContent>
                  {team?.data.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.fullName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>Priority</Label>
              <Select value={priority} onValueChange={(v) => setPriority(v as TaskPriority)} items={{ low: "Low", medium: "Medium", high: "High" }}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">Low</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label>Deadline (optional)</Label>
            <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={handleCreate} disabled={!title || !assignedTo || createTask.isPending}>
            {createTask.isPending ? <Spinner /> : null}
            Assign
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
