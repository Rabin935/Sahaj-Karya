import type { Server as HttpServer } from "http";
import { Server, type Socket } from "socket.io";
import { env } from "../config/env";
import { verifyAccessToken, type AccessTokenPayload } from "../lib/jwt";
import { logger } from "../lib/logger";
import { authorizedRoomsFor, isRoomAuthorizedFor } from "./rooms";

export type SocketSecurityMode = "secure" | "insecure";

export interface RealtimeOptions {
  /**
   * `insecure` is for isolated attack demos only (SOCKET_INSECURE_DEMO=1).
   * Production / normal boot always uses `secure`.
   */
  mode?: SocketSecurityMode;
  /** Extra origins beyond CLIENT_ORIGIN / APP_URL (comma-separated env SOCKET_ALLOWED_ORIGINS). */
  allowedOrigins?: string[];
}

declare module "socket.io" {
  interface SocketData {
    user?: AccessTokenPayload;
    mode?: SocketSecurityMode;
  }
}

let ioSingleton: Server | null = null;

export function getIo(): Server | null {
  return ioSingleton;
}

function buildOriginAllowList(extra?: string[]): Set<string> {
  const list = [
    env.clientOrigin,
    env.appUrl,
    ...(extra ?? []),
    ...(process.env.SOCKET_ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean),
  ].map((o) => o.replace(/\/$/, ""));
  return new Set(list);
}

function extractBearerToken(socket: Socket): string | null {
  const auth = socket.handshake.auth as Record<string, unknown> | undefined;
  if (auth && typeof auth.token === "string" && auth.token.length > 0) {
    return auth.token;
  }
  const header = socket.handshake.headers.authorization;
  if (typeof header === "string" && header.startsWith("Bearer ")) {
    return header.slice("Bearer ".length);
  }
  // Query-string tokens are discouraged (leak via logs/proxies) but accepted
  // only as a last resort for clients that cannot set handshake.auth.
  const q = socket.handshake.query?.token;
  if (typeof q === "string" && q.length > 0) return q;
  return null;
}

/**
 * Attach Socket.IO to the HTTP server for task / payroll status notifications.
 *
 * Secure mode (default):
 * - JWT access token verified with the same HS256 allow-list as REST (`verifyAccessToken`)
 * - Origin must match CLIENT_ORIGIN / APP_URL / SOCKET_ALLOWED_ORIGINS
 * - Rooms are assigned server-side from token claims; client `join` is ignored/rejected
 *
 * Insecure mode (demo only):
 * - No JWT; client may `join` any room string (CSWSH + privilege-escalation demo)
 */
export function attachRealtime(httpServer: HttpServer, options: RealtimeOptions = {}): Server {
  const mode: SocketSecurityMode =
    options.mode ??
    (process.env.SOCKET_INSECURE_DEMO === "1" && !env.isProduction ? "insecure" : "secure");

  const allowList = buildOriginAllowList(options.allowedOrigins);

  const io = new Server(httpServer, {
    path: "/socket.io",
    // Secure: allow-list. Insecure demo: reflect any Origin (CSWSH-friendly).
    cors:
      mode === "secure"
        ? {
            origin: (origin, cb) => {
              // Non-browser clients (no Origin) are OK if JWT auth succeeds later.
              if (!origin) return cb(null, true);
              if (allowList.has(origin.replace(/\/$/, ""))) return cb(null, true);
              return cb(new Error("Origin not allowed"), false);
            },
            credentials: true,
          }
        : { origin: true, credentials: true },
    allowRequest:
      mode === "secure"
        ? (req, cb) => {
            const origin = req.headers.origin;
            if (!origin) {
              // Native / non-browser clients — still gated by JWT middleware.
              return cb(null, true);
            }
            const ok = allowList.has(String(origin).replace(/\/$/, ""));
            return cb(ok ? null : "Origin not allowed", ok);
          }
        : undefined,
  });

  io.use((socket, next) => {
    socket.data.mode = mode;

    if (mode === "insecure") {
      // Vulnerable: trust client-supplied identity claims without verifying a JWT.
      const auth = (socket.handshake.auth ?? {}) as Record<string, unknown>;
      socket.data.user = {
        sub: typeof auth.userId === "string" ? auth.userId : "anonymous",
        role: (typeof auth.role === "string" ? auth.role : "employee") as AccessTokenPayload["role"],
        employeeId: typeof auth.employeeId === "string" ? auth.employeeId : null,
        sectorId: typeof auth.sectorId === "string" ? auth.sectorId : null,
      };
      return next();
    }

    const token = extractBearerToken(socket);
    if (!token) {
      return next(new Error("Authentication required"));
    }
    try {
      socket.data.user = verifyAccessToken(token);
      return next();
    } catch {
      return next(new Error("Invalid or expired access token"));
    }
  });

  io.on("connection", (socket) => {
    const user = socket.data.user;

    if (mode === "insecure") {
      logger.warn("Socket connected in INSECURE demo mode", { id: socket.id });
      // Vulnerable: any client can join any room name.
      socket.on("join", (room: unknown) => {
        if (typeof room === "string" && room.length > 0 && room.length < 200) {
          void socket.join(room);
          socket.emit("joined", { room, insecure: true });
        }
      });
      return;
    }

    if (!user) {
      socket.disconnect(true);
      return;
    }

    const rooms = authorizedRoomsFor(user);
    for (const room of rooms) {
      void socket.join(room);
    }
    socket.emit("subscribed", { rooms });

    // Reject client-driven joins (even if they guess a room name).
    socket.on("join", (room: unknown) => {
      if (typeof room !== "string") {
        socket.emit("error", { code: "INVALID_ROOM", message: "Room must be a string" });
        return;
      }
      if (!isRoomAuthorizedFor(user, room)) {
        socket.emit("error", {
          code: "ROOM_FORBIDDEN",
          message: "Not authorized for requested room",
          room,
        });
        return;
      }
      // Already joined at connect; acknowledge without expanding privileges.
      socket.emit("joined", { room, alreadyAuthorized: true });
    });

    logger.info("Socket subscribed", {
      socketId: socket.id,
      userId: user.sub,
      role: user.role,
      rooms,
    });
  });

  ioSingleton = io;
  logger.info(`Socket.IO attached (mode=${mode}, origins=${[...allowList].join(",") || "none"})`);
  return io;
}
