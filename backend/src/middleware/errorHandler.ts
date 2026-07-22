import { Response, NextFunction } from "express";
import { Request } from "../types/http";
import { logger } from "../lib/logger";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({ error: "Not found" });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }

  const error = err as { code?: string; status?: number; message?: string };

  // Prisma known error codes
  if (error?.code === "P2025") {
    return res.status(404).json({ error: "Resource not found" });
  }
  if (error?.code === "P2002") {
    return res.status(409).json({ error: "A record with these details already exists" });
  }

  logger.error(error?.message ?? "Unhandled error", { stack: (err as Error)?.stack });
  return res.status(error?.status ?? 500).json({ error: "Internal server error" });
}

/** Wraps an async route handler so rejected promises reach errorHandler. */
export function asyncHandler<T extends (req: Request, res: Response, next: NextFunction) => Promise<unknown>>(fn: T) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
