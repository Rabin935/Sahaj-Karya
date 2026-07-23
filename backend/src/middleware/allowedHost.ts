import { Request, Response, NextFunction } from "express";
import { env } from "../config/env";

/**
 * Defense-in-depth Host allow-list. Primary enforcement belongs at Nginx
 * (server_name + default_server 444). When ALLOWED_HOSTS is set, the app
 * also rejects unexpected Host / X-Forwarded-Host values.
 */
export function enforceAllowedHost(req: Request, res: Response, next: NextFunction) {
  if (env.allowedHosts.length === 0) {
    return next();
  }

  const rawHost = req.headers.host ?? "";
  const host = rawHost.split(":")[0].toLowerCase();
  const forwarded = String(req.headers["x-forwarded-host"] ?? "")
    .split(",")[0]
    .trim()
    .split(":")[0]
    .toLowerCase();

  const candidate = forwarded || host;
  if (!candidate || !env.allowedHosts.includes(candidate)) {
    return res.status(400).json({ error: "Invalid Host header" });
  }

  // If a client sends a mismatched X-Forwarded-Host, reject even when Host is OK.
  if (forwarded && forwarded !== host && !env.allowedHosts.includes(host)) {
    return res.status(400).json({ error: "Invalid Host header" });
  }
  if (forwarded && !env.allowedHosts.includes(forwarded)) {
    return res.status(400).json({ error: "Invalid Host header" });
  }

  return next();
}
