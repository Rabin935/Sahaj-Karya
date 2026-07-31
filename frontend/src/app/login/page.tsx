"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2, KeyRound, ShieldAlert, Lock, ScrollText, RefreshCw, ShieldCheck } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { LogoMark } from "@/components/logo";
import { ApiError } from "@/lib/api/client";
import { HUMAN_CHECK_ICONS } from "@/components/human-check-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";

const SECURITY_FEATURES = [
  { icon: KeyRound, label: "TOTP-based MFA enrollment" },
  { icon: ShieldAlert, label: "CAPTCHA after repeated failures" },
  { icon: Lock, label: "AES-256 field-level encryption" },
  { icon: ScrollText, label: "Append-only audit trail" },
  { icon: RefreshCw, label: "Refresh-token rotation & reuse detection" },
  { icon: ShieldCheck, label: "Server-side RBAC on every request" },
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

/** CSP nonce stamped into <head> by the root layout (see src/app/layout.tsx). */
function getCspNonce(): string | undefined {
  const meta = document.querySelector('meta[property="csp-nonce"]') as
    | (HTMLMetaElement & { nonce?: string })
    | null;
  return meta?.nonce || meta?.getAttribute("content") || undefined;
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
    // Cloudflare propagates this nonce to the inline styles/scripts it injects
    // for the widget — required for it to render under a strict style-src.
    const nonce = getCspNonce();
    if (nonce) script.nonce = nonce;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Turnstile script failed"));
    document.head.appendChild(script);
  });
}

interface HumanCheckState {
  challengeId: string;
  targetIcon: string;
  options: string[];
}

export default function LoginPage() {
  const { login, completeHumanCheck, status } = useAuth();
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
  const [humanCheck, setHumanCheck] = useState<HumanCheckState | null>(null);
  const [verifyingIcon, setVerifyingIcon] = useState<string | null>(null);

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
      const outcome = await login(email, password, captchaToken ?? undefined);
      if (outcome.status === "human_check") {
        setHumanCheck({ challengeId: outcome.challengeId, targetIcon: outcome.targetIcon, options: outcome.options });
        return;
      }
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

  async function handleHumanCheckSelect(icon: string) {
    if (!humanCheck || verifyingIcon) return;
    setVerifyingIcon(icon);
    setError(null);
    try {
      await completeHumanCheck(humanCheck.challengeId, icon);
      toast.success("Welcome back");
      router.replace("/dashboard");
      return;
    } catch {
      // Challenge is single-use — burned server-side whether right or wrong.
      // Re-run login with the credentials still held in state to get a fresh one.
      setError("That wasn't quite right — here's a new one.");
      try {
        const outcome = await login(email, password, captchaToken ?? undefined);
        if (outcome.status === "human_check") {
          setHumanCheck({ challengeId: outcome.challengeId, targetIcon: outcome.targetIcon, options: outcome.options });
        } else {
          toast.success("Welcome back");
          router.replace("/dashboard");
        }
      } catch {
        setHumanCheck(null);
        setError("Session expired. Please sign in again.");
      }
    } finally {
      setVerifyingIcon(null);
    }
  }

  function handleHumanCheckBack() {
    setHumanCheck(null);
    setVerifyingIcon(null);
    setError(null);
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
            <LogoMark className="size-5" />
            Sahaj-Karya
          </div>
          <h1 className="text-4xl font-semibold tracking-tight text-balance">
            Role-based HR, payroll &amp; task management, built on server-side access control.
          </h1>
          <p className="max-w-md text-sm text-muted-foreground">
            Every sensitive read and write is authorized on the backend — never trusted from the client.
          </p>
          <div className="grid gap-3 rounded-xl border bg-card/50 p-4 text-sm sm:grid-cols-2">
            {SECURITY_FEATURES.map(({ icon: Icon, label }) => (
              <div key={label} className="flex items-center gap-2.5">
                <Icon className="size-4 shrink-0 text-primary" />
                <span className="text-muted-foreground">{label}</span>
              </div>
            ))}
          </div>
        </div>

        <Card className="mx-auto w-full max-w-sm shadow-lg">
          <CardHeader>
            <div className="mb-1 flex items-center gap-2 lg:hidden">
              <LogoMark className="size-5" />
              <span className="text-sm font-medium">Sahaj-Karya</span>
            </div>
            <CardTitle className="text-xl">{humanCheck ? "Quick check" : "Sign in"}</CardTitle>
            <CardDescription>
              {humanCheck
                ? "Prove you're human before we finish signing you in."
                : "Enter your credentials to access your dashboard."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {humanCheck ? (
              <div className="grid gap-4">
                <div className="grid gap-1.5">
                  <Label>Click the matching icon</Label>
                  <div className="flex items-center justify-center rounded-lg border bg-muted/40 py-6">
                    {(() => {
                      const TargetIcon = HUMAN_CHECK_ICONS[humanCheck.targetIcon];
                      return TargetIcon ? <TargetIcon className="size-10 text-primary" strokeWidth={1.75} /> : null;
                    })()}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {humanCheck.options.map((icon) => {
                    const OptionIcon = HUMAN_CHECK_ICONS[icon];
                    if (!OptionIcon) return null;
                    const isVerifying = verifyingIcon === icon;
                    return (
                      <button
                        key={icon}
                        type="button"
                        disabled={verifyingIcon !== null}
                        onClick={() => handleHumanCheckSelect(icon)}
                        aria-label={`Select icon ${icon}`}
                        className="flex aspect-square items-center justify-center rounded-lg border bg-card transition hover:border-primary hover:bg-accent disabled:opacity-50"
                      >
                        {isVerifying ? (
                          <Loader2 className="size-5 animate-spin text-muted-foreground" />
                        ) : (
                          <OptionIcon className="size-6" strokeWidth={1.75} />
                        )}
                      </button>
                    );
                  })}
                </div>

                {error ? (
                  <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {error}
                  </p>
                ) : null}

                <button
                  type="button"
                  onClick={handleHumanCheckBack}
                  className="justify-self-start text-xs text-muted-foreground hover:text-foreground"
                >
                  ← Back to sign in
                </button>
              </div>
            ) : (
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
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
