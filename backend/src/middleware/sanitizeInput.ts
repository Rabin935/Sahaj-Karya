import { Request, Response, NextFunction } from "express";
import { stripInjectionKeys } from "../lib/sanitize";

/**
 * Global defense-in-depth pass: strips "$"-prefixed and "."-containing keys
 * from req.body and req.query on every request, before any route handler
 * runs. Applied ahead of per-route Zod validation so a schema gap on a
 * future endpoint doesn't leave a raw operator payload reaching the ORM.
 */
export function sanitizeInput(req: Request, _res: Response, next: NextFunction) {
  if (req.body && typeof req.body === "object") {
    req.body = stripInjectionKeys(req.body);
  }

  if (req.query && typeof req.query === "object") {
    const sanitizedQuery = stripInjectionKeys(req.query);
    // Express 5 defines req.query as a getter-only accessor, so a plain
    // assignment throws; redefine the property instead of setting it.
    Object.defineProperty(req, "query", { value: sanitizedQuery, writable: true, configurable: true, enumerable: true });
  }

  next();
}
