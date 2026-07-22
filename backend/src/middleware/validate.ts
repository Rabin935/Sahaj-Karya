import { Request, Response, NextFunction } from "express";
import { ZodSchema, ZodError } from "zod";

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
        return res.status(400).json({ error: "Validation failed", details: err.flatten() });
      }
      return next(err);
    }
  };
}
