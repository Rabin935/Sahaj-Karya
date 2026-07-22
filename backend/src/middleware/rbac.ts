import { Response, NextFunction } from "express";
import { Request } from "../types/http";
import { UserRole } from "@prisma/client";

/** Blocks the request unless req.user.role is one of `roles`. Must run after requireAuth. */
export function requireRole(roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: "Authentication required" });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: "You do not have permission to perform this action" });
    }
    return next();
  };
}

export interface OwnershipContext {
  ownerEmployeeId?: string | null;
  ownerUserId?: string | null;
  sectorId?: string | null;
}

interface RequireOwnershipOptions {
  /** When true (default), a manager whose sectorId matches the resource's sectorId is allowed. */
  allowManagerBySector?: boolean;
}

/**
 * Loads the target resource server-side and authorizes access if:
 *   req.user.employeeId === resource.ownerEmployeeId, OR
 *   req.user.id === resource.ownerUserId, OR
 *   req.user.role is in allowedRoles, OR
 *   req.user.role === 'manager' AND resource.sectorId === req.user.sectorId
 *
 * The resource is always re-fetched from the database inside `loader` —
 * client-supplied sectorId/employeeId in the request body/query is never
 * trusted for the authorization decision. This is the layer that prevents
 * IDOR and cross-sector privilege escalation.
 */
export function requireOwnershipOrRole(
  loader: (req: Request) => Promise<OwnershipContext | null>,
  allowedRoles: UserRole[],
  options: RequireOwnershipOptions = {}
) {
  const { allowManagerBySector = true } = options;

  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: "Authentication required" });

    let resource: OwnershipContext | null;
    try {
      resource = await loader(req);
    } catch (err) {
      return next(err);
    }

    if (!resource) {
      return res.status(404).json({ error: "Resource not found" });
    }

    const { role, id, employeeId, sectorId } = req.user;

    const isOwner =
      (resource.ownerEmployeeId != null && resource.ownerEmployeeId === employeeId) ||
      (resource.ownerUserId != null && resource.ownerUserId === id);

    const hasRoleAccess = allowedRoles.includes(role);

    const isScopedManager =
      allowManagerBySector && role === "manager" && resource.sectorId != null && resource.sectorId === sectorId;

    if (isOwner || hasRoleAccess || isScopedManager) {
      (req as Request & { loadedResource?: OwnershipContext }).loadedResource = resource;
      return next();
    }

    return res.status(403).json({ error: "You do not have permission to access this resource" });
  };
}
