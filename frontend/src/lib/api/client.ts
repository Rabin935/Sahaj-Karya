import { tokenStore } from "./token-store";

const API_PORT = process.env.NEXT_PUBLIC_API_PORT ?? "4000";

/**
 * Resolves the backend origin from the browser's own address (same hostname,
 * API port) rather than a value baked in at build time, so the same build
 * works whether the frontend is opened at localhost or a LAN/VM IP. Set
 * NEXT_PUBLIC_API_URL to override with a fixed origin (e.g. a real prod domain).
 */
function resolveApiBase(): string {
  if (process.env.NEXT_PUBLIC_API_URL) return process.env.NEXT_PUBLIC_API_URL;
  if (typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:${API_PORT}`;
  }
  return `http://localhost:${API_PORT}`;
}

const API_BASE = resolveApiBase();

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown, code?: string) {
    super(message);
    this.status = status;
    this.details = details;
    this.code = code;
  }
}

let refreshInFlight: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${API_BASE}/api/auth/refresh`, { method: "POST", credentials: "include" });
      if (!res.ok) {
        tokenStore.set(null);
        return null;
      }
      const data = (await res.json()) as { accessToken: string };
      tokenStore.set(data.accessToken);
      return data.accessToken;
    } catch {
      tokenStore.set(null);
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

interface ApiFetchOptions extends RequestInit {
  /** Set for a raw Response (e.g. downloading a file) instead of parsed JSON. */
  raw?: boolean;
  /** Extra header carrying the step-up token for sensitive actions. */
  stepUpToken?: string;
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}, _retried = false): Promise<T> {
  const { raw, stepUpToken, ...init } = options;
  const token = tokenStore.get();
  const headers = new Headers(init.headers);

  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (stepUpToken) headers.set("X-Step-Up-Token", stepUpToken);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers, credentials: "include" });

  if (res.status === 401 && !_retried && path !== "/api/auth/refresh") {
    const newToken = await refreshAccessToken();
    if (newToken) return apiFetch<T>(path, options, true);
  }

  if (!res.ok) {
    let body: { error?: string; details?: unknown; code?: string } | null = null;
    try {
      body = await res.json();
    } catch {
      // non-JSON error body
    }
    throw new ApiError(res.status, body?.error ?? res.statusText, body?.details ?? body, body?.code);
  }

  if (raw) return res as unknown as T;
  if (res.status === 204) return undefined as T;

  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export { refreshAccessToken };
