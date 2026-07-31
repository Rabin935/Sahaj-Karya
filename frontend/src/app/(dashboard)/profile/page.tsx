"use client";

import { useRef, useState } from "react";
import { format } from "date-fns";
import { Phone, Save, Star, Fingerprint, Landmark, Briefcase, Building2, CalendarDays, Camera } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/shared/page-header";
import { PageSpinner, Spinner } from "@/components/shared/spinner";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/components/providers/auth-provider";
import { useMyProfile, useUpdateMyProfile, useUploadMyAvatar } from "@/lib/hooks/employees";
import { useSectors } from "@/lib/hooks/sectors";
import { useMyReviews } from "@/lib/hooks/reviews";
import { ROLE_LABELS } from "@/lib/nav-config";
import { ApiError } from "@/lib/api/client";

const AVATAR_ACCEPT = "image/png,image/jpeg,image/webp";
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

function initials(name: string) {
  return name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export default function ProfilePage() {
  const { user } = useAuth();
  const { data: profile, isLoading } = useMyProfile();
  const { data: sectors } = useSectors();
  const { data: reviews } = useMyReviews();
  const updateProfile = useUpdateMyProfile();
  const uploadAvatar = useUploadMyAvatar();
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [phoneDraft, setPhoneDraft] = useState<string | null>(null);

  if (isLoading) return <PageSpinner />;
  if (!profile) return <EmptyState icon={Briefcase} title="No profile found" description="This account has no linked employee record." />;

  const sectorName = sectors?.find((s) => s.id === profile.sectorId)?.name ?? "-";
  const profilePhone = profile.phone ?? "";
  const phone = phoneDraft ?? profilePhone;
  const dirty = phoneDraft !== null && phoneDraft !== profilePhone;

  async function handleSave() {
    try {
      await updateProfile.mutateAsync({ phone });
      setPhoneDraft(null);
      toast.success("Profile updated");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Update failed");
    }
  }

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!AVATAR_ACCEPT.split(",").includes(file.type)) {
      toast.error("Profile pictures must be PNG, JPEG, or WEBP.");
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      toast.error("Image must be 5MB or smaller.");
      return;
    }

    try {
      await uploadAvatar.mutateAsync(file);
      toast.success("Profile picture updated");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Upload failed");
    }
  }

  return (
    <div className="grid gap-6">
      <PageHeader title="My Profile" description="Your personal and employment details." />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardContent className="flex flex-col items-center gap-3 pt-2 text-center">
            <div className="relative">
              <Avatar size="lg" className="size-16">
                {profile.avatarUrl ? <AvatarImage src={profile.avatarUrl} alt={profile.fullName} /> : null}
                <AvatarFallback className="text-lg">{initials(profile.fullName)}</AvatarFallback>
              </Avatar>
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                disabled={uploadAvatar.isPending}
                aria-label="Change profile picture"
                className="absolute -right-1 -bottom-1 flex size-6 items-center justify-center rounded-full border bg-background shadow-sm transition-colors hover:bg-accent disabled:opacity-50"
              >
                {uploadAvatar.isPending ? <Spinner className="size-3" /> : <Camera className="size-3.5" />}
              </button>
              <input
                ref={avatarInputRef}
                type="file"
                accept={AVATAR_ACCEPT}
                onChange={handleAvatarChange}
                className="hidden"
              />
            </div>
            <div>
              <p className="text-lg font-semibold">{profile.fullName}</p>
              <p className="text-sm text-muted-foreground">{user?.email}</p>
            </div>
            <Badge variant="secondary">{user ? ROLE_LABELS[user.role] : ""}</Badge>
            <StatusBadge status={profile.employmentStatus} />

            <div className="mt-2 grid w-full gap-2.5 border-t pt-4 text-left text-sm">
              <InfoRow icon={Briefcase} label="Position" value={profile.position} />
              <InfoRow icon={Building2} label="Sector" value={sectorName} />
              <InfoRow icon={CalendarDays} label="Date joined" value={format(new Date(profile.dateJoined), "MMM d, yyyy")} />
              {profile.nationalId ? <InfoRow icon={Fingerprint} label="National ID" value={profile.nationalId} /> : null}
              {profile.bankAccountNo ? <InfoRow icon={Landmark} label="Bank account" value={profile.bankAccountNo} /> : null}
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Contact details</CardTitle>
              <CardDescription>You can update your own contact fields. Role and salary require HR/Admin.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:max-w-sm">
              <div className="grid gap-1.5">
                <Label htmlFor="phone">Phone number</Label>
                <div className="relative">
                  <Phone className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input id="phone" value={phone} onChange={(e) => setPhoneDraft(e.target.value)} className="pl-8" placeholder="+977-98XXXXXXXX" />
                </div>
              </div>
              <Button onClick={handleSave} disabled={!dirty || updateProfile.isPending} className="w-fit">
                {updateProfile.isPending ? <Spinner /> : <Save className="size-4" />}
                Save changes
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>My performance reviews</CardTitle>
              <CardDescription>Finalized reviews from your manager or HR.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              {reviews?.length ? (
                reviews.map((r) => (
                  <div key={r.id} className="rounded-lg border p-3">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium">{r.period}</p>
                      <div className="flex items-center gap-1 text-amber-500">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star key={i} className={`size-3.5 ${i < r.rating ? "fill-current" : "text-muted-foreground/30"}`} />
                        ))}
                      </div>
                    </div>
                    {r.comments ? <p className="mt-1.5 text-sm text-muted-foreground">{r.comments}</p> : null}
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">No reviews on file yet.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function InfoRow({ icon: Icon, label, value }: { icon: typeof Phone; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-2 text-muted-foreground">
        <Icon className="size-4 shrink-0" />
        {label}
      </span>
      <span className="truncate font-medium">{value}</span>
    </div>
  );
}
