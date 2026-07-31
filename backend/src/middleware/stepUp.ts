import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { JWT_ALGORITHMS } from "../lib/jwt";

const STEP_UP_TTL = "5m";
const SIGN_OPTIONS: jwt.SignOptions = { algorithm: JWT_ALGORITHMS[0] };
const VERIFY_OPTIONS: jwt.VerifyOptions = { algorithms: [...JWT_ALGORITHMS] };

export function signStepUpToken(userId: string): string {
  return jwt.sign({ sub: userId, purpose: "step_up" }, env.jwtAccessSecret, {
    ...SIGN_OPTIONS,
    expiresIn: STEP_UP_TTL,
  });
}

/**
 * Sensitive actions (payroll run/approve/disburse, role change) require a
 * fresh re-authentication or OTP verification even within an active
 * session. Clients obtain a short-lived step-up token from
 * POST /api/auth/mfa/verify and send it via the X-Step-Up-Token header.
 */
export function requireStepUp(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "Authentication required" });

  const token = req.header("X-Step-Up-Token");
  if (!token) {
    return res.status(401).json({ error: "Step-up verification required for this action", code: "STEP_UP_REQUIRED" });
  }

  try {
    const payload = jwt.verify(token, env.jwtAccessSecret, VERIFY_OPTIONS) as {
      sub: string;
      purpose: string;
    };
    if (payload.purpose !== "step_up" || payload.sub !== req.user.id) {
      return res.status(401).json({ error: "Invalid step-up token", code: "STEP_UP_REQUIRED" });
    }
    req.stepUpVerified = true;
    return next();
  } catch {
    return res.status(401).json({ error: "Step-up token expired or invalid", code: "STEP_UP_REQUIRED" });
  }
}
