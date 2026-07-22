"use client";

import { useRef, useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { FileText, Upload, ExternalLink, CheckCircle2 } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PageSpinner, Spinner } from "@/components/shared/spinner";
import { EmptyState } from "@/components/shared/empty-state";
import { useHasRole } from "@/components/shared/role-gate";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDocuments, useUploadDocument, useVerifyDocument, openDocument } from "@/lib/hooks/documents";
import { ApiError } from "@/lib/api/client";
import type { DocType } from "@/lib/api/types";

const DOC_TYPE_LABELS: Record<DocType, string> = {
  id_proof: "ID proof",
  contract: "Contract",
  certificate: "Certificate",
  payslip: "Payslip",
};

export default function DocumentsPage() {
  const isHrOrAdmin = useHasRole(["hr_staff", "admin"]);

  return (
    <div className="grid gap-6">
      <PageHeader title="Documents" description="ID proofs, contracts, certificates and payslips." />

      {isHrOrAdmin ? (
        <Tabs defaultValue="mine">
          <TabsList>
            <TabsTrigger value="mine">My documents</TabsTrigger>
            <TabsTrigger value="queue">Verification queue</TabsTrigger>
          </TabsList>
          <TabsContent value="mine" className="mt-4">
            <MyDocuments />
          </TabsContent>
          <TabsContent value="queue" className="mt-4">
            <VerificationQueue />
          </TabsContent>
        </Tabs>
      ) : (
        <MyDocuments />
      )}
    </div>
  );
}

function MyDocuments() {
  const { data: documents, isLoading } = useDocuments();
  const uploadDocument = useUploadDocument();
  const [docType, setDocType] = useState<DocType>("id_proof");
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await uploadDocument.mutateAsync({ file, docType });
      toast.success("Document uploaded");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Upload failed");
    } finally {
      e.target.value = "";
    }
  }

  return (
    <Card>
      <CardContent className="grid gap-4 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={docType} onValueChange={(v) => setDocType(v as DocType)} items={DOC_TYPE_LABELS}>
            <SelectTrigger size="sm" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(DOC_TYPE_LABELS) as DocType[]).map((t) => (
                <SelectItem key={t} value={t}>
                  {DOC_TYPE_LABELS[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" onClick={() => fileInputRef.current?.click()} disabled={uploadDocument.isPending}>
            {uploadDocument.isPending ? <Spinner /> : <Upload className="size-4" />}
            Upload
          </Button>
          <input ref={fileInputRef} type="file" className="hidden" onChange={handleUpload} accept="image/*,application/pdf" />
          <p className="text-xs text-muted-foreground">PDF or image, magic-byte validated, stored privately behind signed URLs.</p>
        </div>

        {isLoading ? (
          <PageSpinner />
        ) : !documents?.length ? (
          <EmptyState icon={FileText} title="No documents uploaded yet" />
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {documents.map((doc) => (
              <button
                key={doc.id}
                onClick={() => openDocument(doc.id)}
                className="flex items-center gap-2.5 rounded-lg border p-3 text-left text-sm transition-colors hover:bg-accent"
              >
                <FileText className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{doc.originalName ?? DOC_TYPE_LABELS[doc.docType]}</p>
                  <p className="text-xs text-muted-foreground">{DOC_TYPE_LABELS[doc.docType]}</p>
                </div>
                {doc.isVerified ? <CheckCircle2 className="size-4 shrink-0 text-[#0ca30c]" /> : null}
                <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function VerificationQueue() {
  const { data: documents, isLoading } = useDocuments({ isVerified: false });
  const verifyDocument = useVerifyDocument();

  if (isLoading) return <PageSpinner />;
  if (!documents?.length) return <EmptyState icon={CheckCircle2} title="Nothing pending verification" description="All uploaded documents are verified." />;

  return (
    <Card>
      <CardContent className="grid gap-2 pt-1">
        {documents.map((doc) => (
          <div key={doc.id} className="flex items-center justify-between gap-2 rounded-lg border p-3 text-sm">
            <div className="flex min-w-0 items-center gap-2.5">
              <FileText className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className="truncate font-medium">{doc.originalName ?? DOC_TYPE_LABELS[doc.docType]}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {doc.employee?.fullName ?? "—"} · {DOC_TYPE_LABELS[doc.docType]} · {format(new Date(doc.createdAt), "MMM d, yyyy")}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Badge variant="outline">Pending</Badge>
              <Button size="sm" variant="outline" onClick={() => openDocument(doc.id)}>
                <ExternalLink className="size-3.5" /> View
              </Button>
              <Button size="sm" onClick={() => verifyDocument.mutate(doc.id)} disabled={verifyDocument.isPending}>
                Verify
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
