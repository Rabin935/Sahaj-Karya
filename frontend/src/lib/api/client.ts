import { tokenStore } from "./token-store";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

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
