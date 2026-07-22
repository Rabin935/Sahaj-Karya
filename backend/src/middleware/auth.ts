import { Request, Response, NextFunction } from "express";
import { verifyAccessToken } from "../lib/jwt";

/**
 * Verifies the short-lived JWT access token from the Authorization header
 * and attaches the caller's identity to req.user. Every downstream RBAC
 * check reads from req.user — never from anything the client sends in the
 * request body.
 */
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Authentication required" });
  }

  const token = header.slice("Bearer ".length);

  try {
    const payload = verifyAccessToken(token);
    req.user = {
      id: payload.sub,
      role: payload.role,
      employeeId: payload.employeeId,
      sectorId: payload.sectorId,
    };
    return next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired access token" });
  }
}
