"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, ShieldCheck, Loader2 } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { ApiError } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";

const DEMO_ACCOUNTS = [
  { email: "admin@sahaj.test", role: "Admin / CEO" },
  { email: "hr@sahaj.test", role: "HR Staff" },
  { email: "manager.dev@sahaj.test", role: "Manager — Development" },
  { email: "employee@sahaj.test", role: "Employee — Development" },
];

/** Cloudflare Turnstile site key — always-pass test key if unset (dev only). */
const TURNSTILE_SITE_KEY =
  process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "1x00000000000000000000AA";

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          callback: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
        },
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
    onTurnstileApiLoad?: () => void;
  }
}

function loadTurnstileScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>("script[data-sahaj-turnstile]");
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Turnstile script failed")));
      return;
    }
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.dataset.sahajTurnstile = "1";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Turnstile script failed"));
    document.head.appendChild(script);
  });
}

export default function LoginPage() {
  const { login, status } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [captchaRequired, setCaptchaRequired] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const captchaHostRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (status === "authenticated") router.replace("/dashboard");
  }, [status, router]);

  useEffect(() => {
    if (!captchaRequired) return;
    let cancelled = false;

    (async () => {
      try {
        await loadTurnstileScript();
        if (cancelled || !captchaHostRef.current || !window.turnstile) return;
        if (widgetIdRef.current) {
          window.turnstile.remove(widgetIdRef.current);
          widgetIdRef.current = null;
        }
        captchaHostRef.current.innerHTML = "";
        widgetIdRef.current = window.turnstile.render(captchaHostRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          callback: (token) => setCaptchaToken(token),
          "expired-callback": () => setCaptchaToken(null),
          "error-callback": () => setCaptchaToken(null),
        });
      } catch {
        setError("Unable to load CAPTCHA. Please refresh and try again.");
      }
    })();

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [captchaRequired]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password, captchaToken ?? undefined);
      toast.success("Welcome back");
      router.replace("/dashboard");
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "CAPTCHA_REQUIRED" || err.code === "CAPTCHA_FAILURE") {
          setCaptchaRequired(true);
          setCaptchaToken(null);
          if (widgetIdRef.current && window.turnstile) {
            window.turnstile.reset(widgetIdRef.current);
          }
        }
        setError(err.message);
      } else {
        setError("Something went wrong. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex min-h-svh flex-1 items-center justify-center overflow-hidden bg-background p-6">
      <div
        className="pointer-events-none absolute inset-0 -z-10 opacity-70 dark:opacity-40"
        style={{
          background:
            "radial-gradient(60rem 30rem at 15% -10%, color-mix(in oklab, var(--primary), transparent 88%), transparent), radial-gradient(50rem 25rem at 110% 10%, color-mix(in oklab, #2a78d6, transparent 88%), transparent)",
        }}
      />

      <div className="grid w-full max-w-4xl gap-10 lg:grid-cols-2 lg:items-center">
        <div className="hidden flex-col gap-6 lg:flex">
          <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <ShieldCheck className="size-5 text-primary" />
            Sahaj-Karya
          </div>
          <h1 className="text-4xl font-semibold tracking-tight text-balance">
            Role-based HR, payroll &amp; task management, built on server-side access control.
          </h1>
          <p className="max-w-md text-sm text-muted-foreground">
            Every sensitive read and write is authorized on the backend — never trusted from the client. Sign in with a
            demo account below to explore each role.
          </p>
          <div className="grid gap-2 rounded-xl border bg-card/50 p-4 text-sm">
            <p className="font-medium">Demo accounts</p>
            <p className="text-xs text-muted-foreground">Password for all: Password123!</p>
            <div className="mt-1 grid gap-1.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword("Password123!");
                  }}
                  className="flex items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent"
                >
                  <span className="font-mono text-xs">{acc.email}</span>
                  <span className="text-xs text-muted-foreground">{acc.role}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <Card className="mx-auto w-full max-w-sm shadow-lg">
          <CardHeader>
            <div className="mb-1 flex items-center gap-2 lg:hidden">
              <ShieldCheck className="size-5 text-primary" />
              <span className="text-sm font-medium">Sahaj-Karya</span>
            </div>
            <CardTitle className="text-xl">Sign in</CardTitle>
            <CardDescription>Enter your credentials to access your dashboard.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="grid gap-4">
              <div className="grid gap-1.5">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@sahaj.test"
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>

              {captchaRequired ? (
                <div className="grid gap-1.5">
                  <Label>Verification</Label>
                  <div ref={captchaHostRef} className="min-h-[65px]" />
                  <p className="text-xs text-muted-foreground">
                    Extra verification is required after repeated failed sign-in attempts.
                  </p>
                </div>
              ) : null}

              {error ? (
                <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {error}
                </p>
              ) : null}

              <Button type="submit" disabled={submitting || (captchaRequired && !captchaToken)} className="mt-1">
                {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
                Sign in
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
