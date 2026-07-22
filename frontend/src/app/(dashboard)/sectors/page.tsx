"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Building2, Plus, Save } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PageSpinner, Spinner } from "@/components/shared/spinner";
import { EmptyState } from "@/components/shared/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useSectors, useCreateSector, useUpdateSector } from "@/lib/hooks/sectors";
import { useEmployees } from "@/lib/hooks/employees";
import { ApiError } from "@/lib/api/client";
import { RequireRole } from "@/components/shared/require-role";

const NO_HEAD = "__none__";

export default function SectorsPage() {
  return (
    <RequireRole allow={["admin"]}>
      <SectorsPageContent />
    </RequireRole>
  );
}

function SectorsPageContent() {
  const { data: sectors, isLoading } = useSectors();
  const { data: employees } = useEmployees({ pageSize: 100 });
  const updateSector = useUpdateSector();
  const [editing, setEditing] = useState<string | null>(null);
  const [headDraft, setHeadDraft] = useState<string>(NO_HEAD);

  async function saveHead(sectorId: string) {
    try {
      await updateSector.mutateAsync({ id: sectorId, input: { headManagerId: headDraft === NO_HEAD ? null : headDraft } });
      toast.success("Sector updated");
      setEditing(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Update failed");
    }
  }

  return (
    <div className="grid gap-6">
      <PageHeader title="Sectors" description="Company departments used for scoping managers, tasks and reviews." actions={<CreateSectorDialog />} />

      {isLoading ? (
        <PageSpinner />
      ) : !sectors?.length ? (
        <EmptyState icon={Building2} title="No sectors yet" description="Create your first sector to get started." />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Head manager</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sectors.map((s) => {
                const headName = employees?.data.find((e) => e.id === s.headManagerId)?.fullName;
                return (
                  <TableRow key={s.id}>
                    <TableCell className="font-medium">{s.name}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {editing === s.id ? (
                        <Select
                          value={headDraft}
                          onValueChange={(v) => setHeadDraft(v as string)}
                          items={{ [NO_HEAD]: "None", ...Object.fromEntries((employees?.data ?? []).map((e) => [e.id, e.fullName])) }}
                        >
                          <SelectTrigger size="sm" className="w-48">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NO_HEAD}>None</SelectItem>
                            {employees?.data.map((e) => (
                              <SelectItem key={e.id} value={e.id}>
                                {e.fullName}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        headName ?? "—"
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {editing === s.id ? (
                        <Button size="sm" onClick={() => saveHead(s.id)} disabled={updateSector.isPending}>
                          {updateSector.isPending ? <Spinner /> : <Save className="size-3.5" />}
                          Save
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditing(s.id);
                            setHeadDraft(s.headManagerId ?? NO_HEAD);
                          }}
                        >
                          Set head
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}

function CreateSectorDialog() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const createSector = useCreateSector();

  async function handleCreate() {
    try {
      await createSector.mutateAsync({ name });
      toast.success(`Sector "${name}" created`);
      setName("");
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to create sector");
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" />}>
        <Plus className="size-4" /> Add sector
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create sector</DialogTitle>
          <DialogDescription>e.g. Development, Design, QA, Social Media Management.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label>Name</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={handleCreate} disabled={!name || createSector.isPending}>
            {createSector.isPending ? <Spinner /> : null}
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
