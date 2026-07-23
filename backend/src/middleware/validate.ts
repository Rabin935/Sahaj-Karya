import { Request, Response, NextFunction } from "express";
import { ZodSchema, ZodError } from "zod";
import { env } from "../config/env";

type Target = "body" | "query" | "params";

export function validate(schema: ZodSchema, target: Target = "body") {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = schema.parse(req[target]);
      // Express 5 defines req.query as a getter-only accessor, so a plain
      // assignment throws; redefine the property instead of setting it.
      Object.defineProperty(req, target, { value: parsed, writable: true, configurable: true, enumerable: true });
      return next();
    } catch (err) {
      if (err instanceof ZodError) {
        // Production: do not return field-level Zod dumps (can leak expected shapes / received values).
        if (env.isProduction) {
          return res.status(400).json({ error: "Validation failed" });
        }
        return res.status(400).json({ error: "Validation failed", details: err.flatten() });
      }
      return next(err);
    }
  };
}
