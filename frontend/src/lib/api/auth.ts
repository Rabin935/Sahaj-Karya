import { apiFetch } from "./client";
import type { AuthUser } from "./types";

export interface LoginResponse {
  accessToken: string;
  user: AuthUser;
}

export function login(email: string, password: string, captchaToken?: string) {
  return apiFetch<LoginResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({
      email,
      password,
      ...(captchaToken ? { captchaToken } : {}),
    }),
  });
}

export function refresh() {
  return apiFetch<LoginResponse>("/api/auth/refresh", { method: "POST" });
}

export function logout() {
  return apiFetch<void>("/api/auth/logout", { method: "POST" });
}

export function verifyStepUp(input: { otp?: string; password?: string }) {
  return apiFetch<{ stepUpToken: string; expiresInSeconds: number }>("/api/auth/mfa/verify", {
    method: "POST",
    body: JSON.stringify(input),
  });
}
