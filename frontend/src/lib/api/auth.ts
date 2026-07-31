import { apiFetch } from "./client";
import type { AuthUser } from "./types";

export interface LoginResponse {
  accessToken: string;
  user: AuthUser;
}

export interface HumanCheckRequired {
  requiresHumanCheck: true;
  challengeId: string;
  targetIcon: string;
  options: string[];
}

export type LoginOutcome = LoginResponse | HumanCheckRequired;

export function login(email: string, password: string, captchaToken?: string) {
  return apiFetch<LoginOutcome>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({
      email,
      password,
      ...(captchaToken ? { captchaToken } : {}),
    }),
  });
}

export function verifyHumanCheck(challengeId: string, selectedIcon: string) {
  return apiFetch<LoginResponse>("/api/auth/human-check/verify", {
    method: "POST",
    body: JSON.stringify({ challengeId, selectedIcon }),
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

export interface StepUpCaptchaChallenge {
  challengeId: string;
  targetIcon: string;
  options: string[];
}

/** Phase 1 of the payroll "Pay" flow's two-step verification: credential first. */
export function stepUpPasswordInit(input: { otp?: string; password?: string }) {
  return apiFetch<StepUpCaptchaChallenge>("/api/auth/step-up/password", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** Phase 2: click-the-matching-icon captcha — only then is the stepUpToken issued. */
export function stepUpCaptchaConfirm(input: { challengeId: string; selectedIcon: string }) {
  return apiFetch<{ stepUpToken: string; expiresInSeconds: number }>("/api/auth/step-up/captcha", {
    method: "POST",
    body: JSON.stringify(input),
  });
}
