import { Request, Response, NextFunction } from "express";
import { stripInjectionKeys } from "../lib/sanitize";

/**
 * Global defense-in-depth: strip `$`/`.` operator keys and prototype-pollution
 * keys (`__proto__`, `constructor`, `prototype`) from body/query before routes.
 */
export function sanitizeInput(req: Request, _res: Response, next: NextFunction) {
  if (req.body && typeof req.body === "object") {
    req.body = stripInjectionKeys(req.body);
  }

  if (req.query && typeof req.query === "object") {
    const sanitizedQuery = stripInjectionKeys(req.query);
    Object.defineProperty(req, "query", { value: sanitizedQuery, writable: true, configurable: true, enumerable: true });
  }

  next();
}
