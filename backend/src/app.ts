import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import morgan from "morgan";
import { env } from "./config/env";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { sanitizeInput } from "./middleware/sanitizeInput";
import { enforceAllowedHost } from "./middleware/allowedHost";
import { enforceCsrfOrigin } from "./middleware/csrf";
import { rejectAmbiguousBodyHeaders } from "./middleware/rejectAmbiguousBodyHeaders";
import { corsOptions } from "./lib/corsOptions";
import { safeJsonReviver } from "./lib/sanitize";

import authRoutes from "./modules/auth/auth.routes";
import employeesRoutes from "./modules/employees/employees.routes";
import sectorsRoutes from "./modules/sectors/sectors.routes";
import payrollRoutes from "./modules/payroll/payroll.routes";
import webhookRoutes from "./modules/payroll/webhook.routes";
import leaveRoutes from "./modules/leave/leave.routes";
import reviewsRoutes from "./modules/reviews/reviews.routes";
import disciplinaryRoutes from "./modules/disciplinary/disciplinary.routes";
import documentsRoutes from "./modules/documents/documents.routes";
import filesRoutes from "./modules/documents/files.routes";
import tasksRoutes from "./modules/tasks/tasks.routes";
import attendanceRoutes from "./modules/attendance/attendance.routes";
import adminRoutes from "./modules/admin/admin.routes";

export const app = express();

app.set("trust proxy", 1);

app.use(
  helmet({
    // JSON API — no first-party markup is served, so every directive can be
    // locked to 'none'/'self' with no 'unsafe-inline' exception for scripts
    // or styles. Blocks execution/loading of anything an XSS or CSS-injection
    // payload might try to pull in (inline <script>, inline <style>, remote
    // stylesheets, <object>/<embed>, framing).
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        scriptSrc: ["'none'"],
        styleSrc: ["'none'"],
        imgSrc: ["'none'"],
        fontSrc: ["'none'"],
        connectSrc: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: [],
      },
    },
  })
);
app.use(enforceAllowedHost);
// Reject CL+TE / duplicate / obfuscated framing before any body parser runs.
app.use(rejectAmbiguousBodyHeaders);
app.use(cors(corsOptions));
app.use(cookieParser());
// Reviver drops __proto__/constructor/prototype at parse time (PP defense).
app.use(express.json({ limit: "2mb", reviver: safeJsonReviver }));
app.use(sanitizeInput);
// CSRF defense-in-depth: reject cross-site POST/PUT/PATCH/DELETE by Origin/Referer.
app.use(enforceCsrfOrigin);
app.use(morgan(env.isProduction ? "combined" : "dev"));

app.get("/health", (_req, res) => res.json({ status: "ok" }));

app.use("/api/auth", authRoutes);
app.use("/api/employees", employeesRoutes);
app.use("/api/sectors", sectorsRoutes);
app.use("/api/payroll", payrollRoutes);
app.use("/api/webhooks", webhookRoutes);
app.use("/api/leave", leaveRoutes);
app.use("/api/reviews", reviewsRoutes);
app.use("/api/disciplinary", disciplinaryRoutes);
app.use("/api/documents", documentsRoutes);
app.use("/api/files", filesRoutes);
app.use("/api/tasks", tasksRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/admin", adminRoutes);

app.use(notFoundHandler);
app.use(errorHandler);
