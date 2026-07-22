"use client";

import { useState } from "react";
import { toast } from "sonner";
import { UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/shared/spinner";
import { useCreateEmployee } from "@/lib/hooks/employees";
import { useSectors } from "@/lib/hooks/sectors";
import { ApiError } from "@/lib/api/client";
import { ROLE_LABELS } from "@/lib/nav-config";
import type { Role } from "@/lib/api/types";

const ROLES: Role[] = ["employee", "manager", "hr_staff", "admin"];

const EMPTY_FORM = {
  fullName: "",
  email: "",
  password: "",
  role: "employee" as Role,
  sectorId: "",
  position: "",
  dateJoined: new Date().toISOString().slice(0, 10),
  phone: "",
  nationalId: "",
  bankAccountNo: "",
};

export function CreateEmployeeDialog() {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const { data: sectors } = useSectors();
  const createEmployee = useCreateEmployee();

  function update<K extends keyof typeof EMPTY_FORM>(key: K, value: (typeof EMPTY_FORM)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  const valid = form.fullName && form.email && form.password.length >= 8 && form.sectorId && form.position && form.nationalId && form.bankAccountNo;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await createEmployee.mutateAsync(form);
      toast.success(`${form.fullName} added`);
      setForm(EMPTY_FORM);
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not create employee");
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" />}>
        <UserPlus className="size-4" />
        Add employee
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a new employee</DialogTitle>
          <DialogDescription>Creates both the employee record and their login account.</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="grid max-h-[65vh] gap-4 overflow-y-auto px-1">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Full name">
              <Input required value={form.fullName} onChange={(e) => update("fullName", e.target.value)} />
            </Field>
            <Field label="Position">
              <Input required value={form.position} onChange={(e) => update("position", e.target.value)} placeholder="Software Engineer" />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Email">
              <Input required type="email" value={form.email} onChange={(e) => update("email", e.target.value)} />
            </Field>
            <Field label="Temporary password">
              <Input required type="password" minLength={8} value={form.password} onChange={(e) => update("password", e.target.value)} />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Sector">
              <Select
                value={form.sectorId}
                onValueChange={(v) => update("sectorId", v as string)}
                items={Object.fromEntries((sectors ?? []).map((s) => [s.id, s.name]))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select sector" />
                </SelectTrigger>
                <SelectContent>
                  {sectors?.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Role">
              <Select value={form.role} onValueChange={(v) => update("role", v as Role)} items={ROLE_LABELS}>
                <SelectTrigger className="w-full">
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
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Date joined">
              <Input required type="date" value={form.dateJoined} onChange={(e) => update("dateJoined", e.target.value)} />
            </Field>
            <Field label="Phone (optional)">
              <Input value={form.phone} onChange={(e) => update("phone", e.target.value)} placeholder="+977-98XXXXXXXX" />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="National ID">
              <Input required value={form.nationalId} onChange={(e) => update("nationalId", e.target.value)} />
            </Field>
            <Field label="Bank account no.">
              <Input required value={form.bankAccountNo} onChange={(e) => update("bankAccountNo", e.target.value)} />
            </Field>
          </div>
          <p className="-mt-2 text-xs text-muted-foreground">National ID and bank details are encrypted at rest (AES-256-GCM).</p>
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={!valid || createEmployee.isPending}>
            {createEmployee.isPending ? <Spinner /> : null}
            Create employee
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}
