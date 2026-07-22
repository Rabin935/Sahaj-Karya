"use client";

import { ShieldX } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { useHasRole } from "@/components/shared/role-gate";
import { EmptyState } from "@/components/shared/empty-state";
import type { Role } from "@/lib/api/types";

/**
 * Client-side gate for pages restricted to specific roles. The API is the
 * real enforcement boundary (every route already checks the caller's role
 * server-side) — this only prevents a misleading "no data found" state when
 * someone navigates directly to a page their role can't use.
 */
export function RequireRole({ allow, children }: { allow: Role[]; children: React.ReactNode }) {
  const { status } = useAuth();
  const allowed = useHasRole(allow);

  if (status === "loading") return null;
  if (!allowed) {
    return (
      <EmptyState
        icon={ShieldX}
        title="Access restricted"
        description="Your account role doesn't have permission to view this page."
      />
    );
  }

  return <>{children}</>;
}
