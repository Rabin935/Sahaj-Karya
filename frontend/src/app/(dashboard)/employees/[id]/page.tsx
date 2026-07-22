"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { format } from "date-fns";
import { toast } from "sonner";
import {
  ArrowLeft,
  Save,
  UserX,
  Banknote,
  Star,
  ShieldAlert,
  FileText,
  Plus,
  ExternalLink,
  CheckCircle2,
  Upload,
} from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PageSpinner, Spinner } from "@/components/shared/spinner";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { RoleGate, useHasRole } from "@/components/shared/role-gate";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { useEmployee, useUpdateEmployee, useDeactivateEmployee } from "@/lib/hooks/employees";
import { useSectors } from "@/lib/hooks/sectors";
import { useEmployeeSalary, useUpdateSalary } from "@/lib/hooks/payroll";
import { useEmployeeReviews, useCreateReview } from "@/lib/hooks/reviews";
import { useCasesForEmployee, useFileCase, useUpdateCase } from "@/lib/hooks/disciplinary";
import { useDocuments, useUploadDocument, useVerifyDocument, openDocument } from "@/lib/hooks/documents";
import { useStepUp } from "@/components/providers/step-up-provider";
import { ROLE_LABELS } from "@/lib/nav-config";
import { ApiError } from "@/lib/api/client";
import type { EmploymentStatus, DisciplinaryStatus, DocType } from "@/lib/api/types";

function initials(name: string) {
  return name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
}

export default function EmployeeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: employee, isLoading } = useEmployee(id);
  const { data: sectors } = useSectors();
  const isHrOrAdmin = useHasRole(["hr_staff", "admin"]);
  const isAdmin = useHasRole(["admin"]);

  if (isLoading) return <PageSpinner />;
  if (!employee) return <EmptyState icon={UserX} title="Employee not found" />;

  return (
    <div className="grid gap-6">
      <Button variant="ghost" size="sm" className="w-fit" onClick={() => router.push("/employees")}>
        <ArrowLeft className="size-4" /> Back to employees
      </Button>

      <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Avatar size="lg" className="size-12">
            <AvatarFallback>{initials(employee.fullName)}</AvatarFallback>
          </Avatar>
          <div>
            <h1 className="text-xl font-semibold">{employee.fullName}</h1>
            <p className="text-sm text-muted-foreground">
              {employee.position} · {sectors?.find((s) => s.id === employee.sectorId)?.name ?? "—"}
            </p>
          </div>
          {employee.role ? <Badge variant="outline">{ROLE_LABELS[employee.role]}</Badge> : null}
          <StatusBadge status={employee.employmentStatus} />
        </div>

        {isAdmin && employee.employmentStatus !== "terminated" ? (
          <AlertDialog>
            <AlertDialogTrigger render={<Button variant="destructive" size="sm" />}>
              <UserX className="size-4" /> Deactivate
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Deactivate {employee.fullName}?</AlertDialogTitle>
                <AlertDialogDescription>
                  This marks the employee as terminated and disables their login. This action can only be reversed by HR/Admin editing the record.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <DeactivateAction employeeId={employee.id} />
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : null}
      </div>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          {isHrOrAdmin ? <TabsTrigger value="payroll">Payroll</TabsTrigger> : null}
          <TabsTrigger value="reviews">Reviews</TabsTrigger>
          {isHrOrAdmin ? <TabsTrigger value="disciplinary">Disciplinary</TabsTrigger> : null}
          {isHrOrAdmin ? <TabsTrigger value="documents">Documents</TabsTrigger> : null}
        </TabsList>

        <TabsContent value="overview" className="mt-4">
          <OverviewTab employeeId={employee.id} />
        </TabsContent>
        {isHrOrAdmin ? (
          <TabsContent value="payroll" className="mt-4">
            <PayrollTab employeeId={employee.id} />
          </TabsContent>
        ) : null}
        <TabsContent value="reviews" className="mt-4">
          <ReviewsTab employeeId={employee.id} />
        </TabsContent>
        {isHrOrAdmin ? (
          <TabsContent value="disciplinary" className="mt-4">
            <DisciplinaryTab employeeId={employee.id} />
          </TabsContent>
        ) : null}
        {isHrOrAdmin ? (
          <TabsContent value="documents" className="mt-4">
            <DocumentsTab employeeId={employee.id} />
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  );
}

function DeactivateAction({ employeeId }: { employeeId: string }) {
  const deactivate = useDeactivateEmployee();
  const router = useRouter();
  return (
    <AlertDialogAction
      onClick={async () => {
        try {
          await deactivate.mutateAsync(employeeId);
          toast.success("Employee deactivated");
          router.push("/employees");
        } catch (err) {
          toast.error(err instanceof ApiError ? err.message : "Failed to deactivate");
        }
      }}
    >
      Deactivate
    </AlertDialogAction>
  );
}

// ---------------------------------------------------------------------------

function OverviewTab({ employeeId }: { employeeId: string }) {
  const { data: employee } = useEmployee(employeeId);
  const { data: sectors } = useSectors();
  const isHrOrAdmin = useHasRole(["hr_staff", "admin"]);
  const updateEmployee = useUpdateEmployee(employeeId);

  const [form, setForm] = useState({ fullName: "", position: "", phone: "", sectorId: "", employmentStatus: "active" as EmploymentStatus });

  useEffect(() => {
    if (employee) {
      setForm({
        fullName: employee.fullName,
        position: employee.position,
        phone: employee.phone ?? "",
        sectorId: employee.sectorId,
        employmentStatus: employee.employmentStatus,
      });
    }
  }, [employee]);

  if (!employee) return <PageSpinner />;

  async function handleSave() {
    try {
      await updateEmployee.mutateAsync(form);
      toast.success("Employee updated");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Update failed");
    }
  }

  if (!isHrOrAdmin) {
    return (
      <Card>
        <CardContent className="grid gap-2.5 pt-2 text-sm">
          <Row label="Full name" value={employee.fullName} />
          <Row label="Position" value={employee.position} />
          <Row label="Sector" value={sectors?.find((s) => s.id === employee.sectorId)?.name ?? "—"} />
          <Row label="Date joined" value={format(new Date(employee.dateJoined), "MMM d, yyyy")} />
          <Row label="Phone" value={employee.phone ?? "—"} />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Employee record</CardTitle>
        <CardDescription>Editable by HR/Admin. Role changes require Admin via Users &amp; Roles.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label>Full name</Label>
          <Input value={form.fullName} onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))} />
        </div>
        <div className="grid gap-1.5">
          <Label>Position</Label>
          <Input value={form.position} onChange={(e) => setForm((f) => ({ ...f, position: e.target.value }))} />
        </div>
        <div className="grid gap-1.5">
          <Label>Sector</Label>
          <Select
            value={form.sectorId}
            onValueChange={(v) => setForm((f) => ({ ...f, sectorId: v as string }))}
            items={Object.fromEntries((sectors ?? []).map((s) => [s.id, s.name]))}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sectors?.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label>Employment status</Label>
          <Select
            value={form.employmentStatus}
            onValueChange={(v) => setForm((f) => ({ ...f, employmentStatus: v as EmploymentStatus }))}
            items={{ active: "Active", on_leave: "On leave", terminated: "Terminated" }}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="on_leave">On leave</SelectItem>
              <SelectItem value="terminated">Terminated</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5 sm:col-span-2">
          <Label>Phone</Label>
          <Input value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
        </div>
      </CardContent>
      <CardFooter className="justify-end">
        <Button onClick={handleSave} disabled={updateEmployee.isPending}>
          {updateEmployee.isPending ? <Spinner /> : <Save className="size-4" />}
          Save changes
        </Button>
      </CardFooter>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between border-b pb-2 last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium">{value}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------

function PayrollTab({ employeeId }: { employeeId: string }) {
  const { data, isLoading } = useEmployeeSalary(employeeId);
  const updateSalary = useUpdateSalary(employeeId);
  const { requestStepUp } = useStepUp();
  const [form, setForm] = useState({ baseSalary: "", allowances: "0", taxBracket: "15" });

  if (isLoading) return <PageSpinner />;

  const current = data?.records[0];

  async function handleUpdate() {
    try {
      await requestStepUp("Updating salary is a sensitive action and requires re-authentication.");
      await updateSalary.mutateAsync({
        baseSalary: Number(form.baseSalary),
        allowances: Number(form.allowances),
        taxBracket: form.taxBracket,
      });
      toast.success("Salary updated — a new payroll record is now effective");
      setForm({ baseSalary: "", allowances: "0", taxBracket: "15" });
    } catch (err) {
      if (err instanceof ApiError) toast.error(err.message);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Current compensation</CardTitle>
        </CardHeader>
        <CardContent>
          {current ? (
            <div className="grid gap-2.5 text-sm">
              <Row label="Base salary" value={current.baseSalary.toLocaleString()} />
              <Row label="Allowances" value={current.allowances.toLocaleString()} />
              <Row label="Tax bracket" value={`${current.taxBracket}%`} />
              <Row label="Effective from" value={format(new Date(current.effectiveFrom), "MMM d, yyyy")} />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No payroll record configured yet.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Update salary</CardTitle>
          <CardDescription>Creates a new effective record; history is preserved. Requires step-up verification.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label>Base salary</Label>
              <Input type="number" min={0} value={form.baseSalary} onChange={(e) => setForm((f) => ({ ...f, baseSalary: e.target.value }))} />
            </div>
            <div className="grid gap-1.5">
              <Label>Allowances</Label>
              <Input type="number" min={0} value={form.allowances} onChange={(e) => setForm((f) => ({ ...f, allowances: e.target.value }))} />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label>Tax bracket (%)</Label>
            <Input type="number" min={0} max={100} value={form.taxBracket} onChange={(e) => setForm((f) => ({ ...f, taxBracket: e.target.value }))} />
          </div>
          <Button onClick={handleUpdate} disabled={!form.baseSalary || updateSalary.isPending} className="w-fit">
            {updateSalary.isPending ? <Spinner /> : <Banknote className="size-4" />}
            Apply new salary
          </Button>
        </CardContent>
      </Card>

      {data?.records && data.records.length > 1 ? (
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>History</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2">
            {data.records.map((r) => (
              <div key={r.id} className="flex items-center justify-between border-b pb-2 text-sm last:border-0">
                <span>{format(new Date(r.effectiveFrom), "MMM d, yyyy")}</span>
                <span>{r.baseSalary.toLocaleString()} base + {r.allowances.toLocaleString()} allowances</span>
                <span className="text-muted-foreground">{r.taxBracket}% tax</span>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------

function ReviewsTab({ employeeId }: { employeeId: string }) {
  const { data: reviews, isLoading } = useEmployeeReviews(employeeId);
  const createReview = useCreateReview();
  const [period, setPeriod] = useState("");
  const [rating, setRating] = useState("5");
  const [comments, setComments] = useState("");

  async function handleCreate() {
    try {
      await createReview.mutateAsync({ employeeId, period, rating: Number(rating), comments: comments || undefined });
      toast.success("Review submitted");
      setPeriod("");
      setComments("");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to submit review");
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>New review</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label>Period</Label>
              <Input value={period} onChange={(e) => setPeriod(e.target.value)} placeholder="Q3-2026" />
            </div>
            <div className="grid gap-1.5">
              <Label>Rating</Label>
              <Select
                value={rating}
                onValueChange={(v) => setRating(v as string)}
                items={Object.fromEntries([1, 2, 3, 4, 5].map((n) => [String(n), `${n} — ${"★".repeat(n)}`]))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n} — {"★".repeat(n)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label>Comments</Label>
            <Textarea value={comments} onChange={(e) => setComments(e.target.value)} rows={3} />
          </div>
          <Button onClick={handleCreate} disabled={!period || createReview.isPending} className="w-fit">
            {createReview.isPending ? <Spinner /> : <Plus className="size-4" />}
            Submit review
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Review history</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {isLoading ? (
            <Spinner />
          ) : reviews?.length ? (
            reviews.map((r) => (
              <div key={r.id} className="rounded-lg border p-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-medium">{r.period}</span>
                  <span className="flex items-center gap-1 text-amber-500">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star key={i} className={`size-3.5 ${i < r.rating ? "fill-current" : "text-muted-foreground/30"}`} />
                    ))}
                  </span>
                </div>
                {r.comments ? <p className="mt-1 text-muted-foreground">{r.comments}</p> : null}
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">No reviews yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------

function DisciplinaryTab({ employeeId }: { employeeId: string }) {
  const { data: cases, isLoading } = useCasesForEmployee(employeeId);
  const fileCase = useFileCase();
  const updateCase = useUpdateCase(employeeId);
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
      toast.success("Case status updated");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Update failed");
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>File a case</CardTitle>
          <CardDescription>Case descriptions are encrypted at rest.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Category</Label>
            <Input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Policy violation" />
          </div>
          <div className="grid gap-1.5">
            <Label>Description</Label>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} />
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
                <p className="mt-1.5 text-xs text-muted-foreground">Filed {format(new Date(c.createdAt), "MMM d, yyyy")}</p>
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">No disciplinary cases on file.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------

function DocumentsTab({ employeeId }: { employeeId: string }) {
  const { data: documents, isLoading } = useDocuments({ employeeId });
  const uploadDocument = useUploadDocument();
  const verifyDocument = useVerifyDocument();
  const [docType, setDocType] = useState<DocType>("id_proof");
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await uploadDocument.mutateAsync({ file, docType, employeeId });
      toast.success("Document uploaded");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Upload failed");
    } finally {
      e.target.value = "";
    }
  }

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <div>
          <CardTitle>Documents</CardTitle>
          <CardDescription>ID proofs, contracts, certificates, payslips.</CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Select
            value={docType}
            onValueChange={(v) => setDocType(v as DocType)}
            items={{ id_proof: "ID proof", contract: "Contract", certificate: "Certificate", payslip: "Payslip" }}
          >
            <SelectTrigger size="sm" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="id_proof">ID proof</SelectItem>
              <SelectItem value="contract">Contract</SelectItem>
              <SelectItem value="certificate">Certificate</SelectItem>
              <SelectItem value="payslip">Payslip</SelectItem>
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" onClick={() => fileInputRef.current?.click()} disabled={uploadDocument.isPending}>
            {uploadDocument.isPending ? <Spinner /> : <Upload className="size-4" />}
            Upload
          </Button>
          <input ref={fileInputRef} type="file" className="hidden" onChange={handleUpload} accept="image/*,application/pdf" />
        </div>
      </CardHeader>
      <CardContent className="grid gap-2">
        {isLoading ? (
          <Spinner />
        ) : documents?.length ? (
          documents.map((doc) => (
            <div key={doc.id} className="flex items-center justify-between gap-2 rounded-lg border p-3 text-sm">
              <div className="flex min-w-0 items-center gap-2">
                <FileText className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="truncate font-medium">{doc.originalName ?? doc.docType}</p>
                  <p className="text-xs text-muted-foreground capitalize">{doc.docType.replace("_", " ")}</p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {doc.isVerified ? (
                  <Badge variant="secondary" className="gap-1">
                    <CheckCircle2 className="size-3" /> Verified
                  </Badge>
                ) : (
                  <Button size="xs" variant="outline" onClick={() => verifyDocument.mutate(doc.id)} disabled={verifyDocument.isPending}>
                    Verify
                  </Button>
                )}
                <Button size="icon-sm" variant="ghost" onClick={() => openDocument(doc.id)}>
                  <ExternalLink className="size-4" />
                </Button>
              </div>
            </div>
          ))
        ) : (
          <p className="text-sm text-muted-foreground">No documents uploaded yet.</p>
        )}
      </CardContent>
    </Card>
  );
}
