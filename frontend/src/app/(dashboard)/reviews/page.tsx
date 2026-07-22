"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Star, Plus } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PageSpinner, Spinner } from "@/components/shared/spinner";
import { EmptyState } from "@/components/shared/empty-state";
import { useHasRole } from "@/components/shared/role-gate";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMyReviews, useEmployeeReviews, useCreateReview } from "@/lib/hooks/reviews";
import { useEmployees } from "@/lib/hooks/employees";
import { ApiError } from "@/lib/api/client";

export default function ReviewsPage() {
  const canReview = useHasRole(["manager", "hr_staff", "admin"]);

  return (
    <div className="grid gap-6">
      <PageHeader title="Performance Reviews" description="Feedback and ratings across review periods." />

      {canReview ? (
        <Tabs defaultValue="mine">
          <TabsList>
            <TabsTrigger value="mine">My reviews</TabsTrigger>
            <TabsTrigger value="give">Give a review</TabsTrigger>
          </TabsList>
          <TabsContent value="mine" className="mt-4">
            <MyReviewsList />
          </TabsContent>
          <TabsContent value="give" className="mt-4">
            <GiveReviewPanel />
          </TabsContent>
        </Tabs>
      ) : (
        <MyReviewsList />
      )}
    </div>
  );
}

function RatingStars({ rating }: { rating: number }) {
  return (
    <span className="flex items-center gap-0.5 text-amber-500">
      {Array.from({ length: 5 }).map((_, i) => (
        <Star key={i} className={`size-3.5 ${i < rating ? "fill-current" : "text-muted-foreground/30"}`} />
      ))}
    </span>
  );
}

function MyReviewsList() {
  const { data, isLoading } = useMyReviews();
  if (isLoading) return <PageSpinner />;
  if (!data?.length) return <EmptyState icon={Star} title="No reviews yet" description="Reviews from your manager or HR will appear here." />;

  return (
    <div className="grid gap-3">
      {data.map((r) => (
        <Card key={r.id}>
          <CardContent className="grid gap-1.5 pt-1">
            <div className="flex items-center justify-between">
              <p className="font-medium">{r.period}</p>
              <RatingStars rating={r.rating} />
            </div>
            {r.comments ? <p className="text-sm text-muted-foreground">{r.comments}</p> : null}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function GiveReviewPanel() {
  const { data: employees } = useEmployees({ pageSize: 100 });
  const [employeeId, setEmployeeId] = useState("");
  const { data: reviews } = useEmployeeReviews(employeeId || undefined);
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
          <CardDescription>Select an employee within your access scope.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Employee</Label>
            <Select
              value={employeeId}
              onValueChange={(v) => setEmployeeId(v as string)}
              items={Object.fromEntries((employees?.data ?? []).map((e) => [e.id, e.fullName]))}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select employee" />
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
          <Button onClick={handleCreate} disabled={!employeeId || !period || createReview.isPending} className="w-fit">
            {createReview.isPending ? <Spinner /> : <Plus className="size-4" />}
            Submit review
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>History</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {!employeeId ? (
            <p className="text-sm text-muted-foreground">Select an employee to see their review history.</p>
          ) : reviews?.length ? (
            reviews.map((r) => (
              <div key={r.id} className="rounded-lg border p-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-medium">{r.period}</span>
                  <RatingStars rating={r.rating} />
                </div>
                {r.comments ? <p className="mt-1 text-muted-foreground">{r.comments}</p> : null}
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">No reviews yet for this employee.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
