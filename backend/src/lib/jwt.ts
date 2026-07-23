import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { UserRole } from "@prisma/client";

/**
 * Strict HMAC allow-list. Passing `algorithms` on every verify rejects:
 * - `alg: "none"` (unsigned tokens)
 * - algorithm-confusion (e.g. RS256/ES256 forged tokens verified as HMAC)
 * - unexpected HMAC variants not in the allow-list
 */
export const JWT_ALGORITHMS = ["HS256"] as const;
export type JwtAlgorithm = (typeof JWT_ALGORITHMS)[number];

const SIGN_OPTIONS: jwt.SignOptions = { algorithm: JWT_ALGORITHMS[0] };
const VERIFY_OPTIONS: jwt.VerifyOptions = { algorithms: [...JWT_ALGORITHMS] };

export interface AccessTokenPayload {
  sub: string; // user id
  role: UserRole;
  employeeId: string | null;
  sectorId: string | null;
}

export interface RefreshTokenPayload {
  sub: string; // user id
  familyId: string;
  jti: string;
}

function assertAccessClaims(payload: unknown): AccessTokenPayload {
  if (!payload || typeof payload !== "object") {
    throw new Error("Invalid access token payload");
  }
  const p = payload as Record<string, unknown>;
  if (typeof p.sub !== "string" || !p.sub) {
    throw new Error("Access token missing sub");
  }
  if (typeof p.role !== "string" || !p.role) {
    throw new Error("Access token missing role");
  }
  // Reject unexpected sensitive claims that must never appear in JWTs
  // (JWTs are only base64-encoded, not encrypted).
  for (const forbidden of ["salary", "nationalId", "ssn", "bankAccount", "password", "passwordHash"]) {
    if (forbidden in p) {
      throw new Error(`Access token must not contain sensitive claim: ${forbidden}`);
    }
  }
  return {
    sub: p.sub,
    role: p.role as UserRole,
    employeeId: (p.employeeId as string | null) ?? null,
    sectorId: (p.sectorId as string | null) ?? null,
  };
}

function assertRefreshClaims(payload: unknown): RefreshTokenPayload {
  if (!payload || typeof payload !== "object") {
    throw new Error("Invalid refresh token payload");
  }
  const p = payload as Record<string, unknown>;
  if (typeof p.sub !== "string" || !p.sub) {
    throw new Error("Refresh token missing sub");
  }
  if (typeof p.familyId !== "string" || !p.familyId) {
    throw new Error("Refresh token missing familyId");
  }
  if (typeof p.jti !== "string" || !p.jti) {
    throw new Error("Refresh token missing jti");
  }
  return { sub: p.sub, familyId: p.familyId, jti: p.jti };
}

export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, env.jwtAccessSecret, {
    ...SIGN_OPTIONS,
    expiresIn: env.jwtAccessTtl as jwt.SignOptions["expiresIn"],
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.jwtAccessSecret, VERIFY_OPTIONS);
  return assertAccessClaims(decoded);
}

export function signRefreshToken(payload: RefreshTokenPayload): string {
  return jwt.sign(payload, env.jwtRefreshSecret, {
    ...SIGN_OPTIONS,
    expiresIn: `${env.jwtRefreshTtlDays}d`,
  });
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  const decoded = jwt.verify(token, env.jwtRefreshSecret, VERIFY_OPTIONS);
  return assertRefreshClaims(decoded);
}
