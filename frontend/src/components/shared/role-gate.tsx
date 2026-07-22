"use client";

import { useAuth } from "@/components/providers/auth-provider";
import type { Role } from "@/lib/api/types";

export function RoleGate({ allow, children }: { allow: Role[]; children: React.ReactNode }) {
  const { user } = useAuth();
  if (!user || !allow.includes(user.role)) return null;
  return <>{children}</>;
}

export function useHasRole(allow: Role[]): boolean {
  const { user } = useAuth();
  return Boolean(user && allow.includes(user.role));
}
