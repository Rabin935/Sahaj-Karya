import { Response, NextFunction } from "express";
import { Request } from "../types/http";
import { env } from "../config/env";
import { logger, scrubForLog } from "../lib/logger";

export class HttpError extends Error {
  status: number;
  /** Stable machine-readable code for clients (optional). */
  code?: string;
  /**
   * Message safe to show to API clients. Defaults to `message`.
   * Prefer short, non-enumerating strings (no IDs, paths, SQL, or stack).
   */
  publicMessage: string;

  constructor(status: number, message: string, opts?: { publicMessage?: string; code?: string }) {
    super(message);
    this.status = status;
    this.publicMessage = opts?.publicMessage ?? message;
    this.code = opts?.code;
  }
}

/** Strip UUIDs, absolute paths, and stack-like fragments from client text. */
export function sanitizeClientErrorMessage(message: string): string {
  let out = message;
  out = out.replace(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
    "[id]",
  );
  // Windows + POSIX paths before stripping "at ..." frames
  out = out.replace(/[A-Za-z]:\\[^\s"'`]+/g, "[path]");
  out = out.replace(/\/(?:home|Users|var|tmp|app|opt|usr)\/[^\s"'`]+/g, "[path]");
  out = out.replace(/\b[\w./\\-]+\.(?:ts|js|tsx|jsx|mjs|cjs):\d+(?::\d+)?\b/g, "[path]");
  out = out.replace(/\s+at\s+\S+.*/g, "");
  if (out.length > 200) out = out.slice(0, 200) + "…";
  return out.trim() || "Request failed";
}

function clientPayload(status: number, publicMessage: string, code?: string) {
  const body: Record<string, unknown> = {
    error: env.isProduction ? sanitizeClientErrorMessage(publicMessage) : publicMessage,
  };
  if (code) body.code = code;
  // Never attach stack / path / prisma meta to the client body.
  return body;
}

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ error: "Not found" });
}

/**
 * Centralized error handler: full detail (scrubbed) goes to server logs only;
 * clients receive stable, minimal messages — never stacks, file paths, or DB dumps.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    logger.warn("HttpError", scrubForLog({
      status: err.status,
      code: err.code,
      message: err.message,
      path: req.path,
      method: req.method,
    }));
    return res.status(err.status).json(clientPayload(err.status, err.publicMessage, err.code));
  }

  const error = err as { code?: string; status?: number; message?: string; meta?: unknown; stack?: string };

  if (error?.code === "P2025") {
    return res.status(404).json({ error: "Resource not found" });
  }
  if (error?.code === "P2002") {
    return res.status(409).json({ error: "A record with these details already exists" });
  }

  // Prisma / unexpected errors — log everything useful, return a generic body.
  logger.error("Unhandled error", scrubForLog({
    message: error?.message ?? "Unhandled error",
    code: error?.code,
    meta: error?.meta,
    stack: (err as Error)?.stack,
    path: req.path,
    method: req.method,
  }));

  const status = error?.status && error.status >= 400 && error.status < 600 ? error.status : 500;
  if (status >= 500) {
    return res.status(status).json({ error: "Internal server error" });
  }
  // Non-HttpError 4xx with a message (rare) — still sanitize in production.
  return res.status(status).json(
    clientPayload(status, env.isProduction ? "Request failed" : error?.message ?? "Request failed"),
  );
}

/** Wraps an async route handler so rejected promises reach errorHandler. */
export function asyncHandler<T extends (req: Request, res: Response, next: NextFunction) => Promise<unknown>>(fn: T) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
