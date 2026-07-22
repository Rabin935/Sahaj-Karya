"use client";

import { useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { ShieldAlert } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Spinner } from "@/components/shared/spinner";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCasesForEmployee, useFileCase, useUpdateCase } from "@/lib/hooks/disciplinary";
import { useEmployees } from "@/lib/hooks/employees";
import { ApiError } from "@/lib/api/client";
import type { DisciplinaryStatus } from "@/lib/api/types";
import { RequireRole } from "@/components/shared/require-role";

export default function DisciplinaryPage() {
  return (
    <RequireRole allow={["hr_staff", "admin"]}>
      <DisciplinaryPageContent />
    </RequireRole>
  );
}

function DisciplinaryPageContent() {
  const { data: employees } = useEmployees({ pageSize: 100 });
  const [employeeId, setEmployeeId] = useState("");
  const { data: cases, isLoading, isError, error } = useCasesForEmployee(employeeId || undefined);
  const fileCase = useFileCase();
  const updateCase = useUpdateCase(employeeId || undefined);

  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");

  async function handleFile() {
    try {
      await fileCase.mutateAsync({ employeeId, category, description });
      toast.success("Case filed");
      setCategory("");
      setDescription("");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to file case");
    }
  }

  async function handleStatusChange(id: string, status: DisciplinaryStatus) {
    try {
      await updateCase.mutateAsync({ id, input: { status } });
      toast.success("Status updated");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Update failed");
    }
  }

  return (
    <div className="grid gap-6">
      <PageHeader title="Disciplinary Cases" description="Confidential case files. Descriptions are encrypted at rest." />

      <Card>
        <CardContent className="pt-1">
          <div className="grid max-w-sm gap-1.5">
            <Label>Employee</Label>
            <Select
              value={employeeId}
              onValueChange={(v) => setEmployeeId(v as string)}
              items={Object.fromEntries((employees?.data ?? []).map((e) => [e.id, e.fullName]))}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select an employee" />
              </SelectTrigger>
              <SelectContent>
                {employees?.data.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.fullName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {!employeeId ? (
        <EmptyState icon={ShieldAlert} title="Select an employee" description="Choose an employee above to view or file disciplinary cases." />
      ) : isError ? (
        <Card>
          <CardContent className="pt-1 text-sm text-destructive">{error instanceof ApiError ? error.message : "Unable to load case records."}</CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>File a new case</CardTitle>
              <CardDescription>This creates a confidential, encrypted record.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              <div className="grid gap-1.5">
                <Label>Category</Label>
                <Input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Policy violation" />
              </div>
              <div className="grid gap-1.5">
                <Label>Description</Label>
                <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={5} />
              </div>
              <Button variant="destructive" onClick={handleFile} disabled={!category || !description || fileCase.isPending} className="w-fit">
                {fileCase.isPending ? <Spinner /> : <ShieldAlert className="size-4" />}
                File case
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Case history</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              {isLoading ? (
                <Spinner />
              ) : cases?.length ? (
                cases.map((c) => (
                  <div key={c.id} className="rounded-lg border p-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{c.category}</span>
                      <Select
                        value={c.status}
                        onValueChange={(v) => handleStatusChange(c.id, v as DisciplinaryStatus)}
                        items={{ open: "Open", investigating: "Investigating", closed: "Closed" }}
                      >
                        <SelectTrigger size="sm" className="w-36">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="open">Open</SelectItem>
                          <SelectItem value="investigating">Investigating</SelectItem>
                          <SelectItem value="closed">Closed</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <p className="mt-1.5 text-muted-foreground">{c.description}</p>
                    <div className="mt-2 flex items-center justify-between">
                      <StatusBadge status={c.status} />
                      <span className="text-xs text-muted-foreground">Filed {format(new Date(c.createdAt), "MMM d, yyyy")}</span>
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">No disciplinary cases on file.</p>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
