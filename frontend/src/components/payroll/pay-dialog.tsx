"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/shared/spinner";
import { StatusBadge } from "@/components/shared/status-badge";
import { PaymentQr } from "./payment-qr";
import { HUMAN_CHECK_ICONS } from "@/components/human-check-icons";
import { stepUpPasswordInit, stepUpCaptchaConfirm, type StepUpCaptchaChallenge } from "@/lib/api/auth";
import { usePreviewPay, usePay, usePayAll } from "@/lib/hooks/payroll";
import { ApiError } from "@/lib/api/client";
import { formatCurrency } from "@/lib/utils";

export type PayDialogTarget =
  | { mode: "single"; employeeId: string; employeeName: string }
  | { mode: "bulk"; count: number };

type Stage = "confirm" | "qr" | "password" | "captcha" | "processing" | "result";

interface ResultState {
  status: "success" | "failed";
  gatewayRefId?: string | null;
  message?: string;
  summary?: { succeeded: number; failed: number; alreadyPaid: number; skipped: number };
}

/**
 * Outer shell owns only the Dialog's open/closed state. The body is
 * conditionally mounted (not just hidden) whenever a target is set, so every
 * fresh "open" is a fresh mount — stage/result/display-id reset for free
 * without an effect syncing state off the `target` prop.
 */
export function PayDialog({
  target,
  period,
  onOpenChange,
}: {
  target: PayDialogTarget | null;
  period: string;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && onOpenChange(false)}>
      <DialogContent>
        {target ? <PayDialogBody target={target} period={period} onClose={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function PayDialogBody({
  target,
  period,
  onClose,
}: {
  target: PayDialogTarget;
  period: string;
  onClose: () => void;
}) {
  const [stage, setStage] = useState<Stage>("confirm");
  const [result, setResult] = useState<ResultState | null>(null);
  const [displayId] = useState(() => crypto.randomUUID());
  const payMutation = usePay();
  const payAllMutation = usePayAll();

  // Phase 1: credential (password or authenticator code).
  const [credMode, setCredMode] = useState<"password" | "otp">("password");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [credSubmitting, setCredSubmitting] = useState(false);
  const [credError, setCredError] = useState<string | null>(null);

  // Phase 2: click-the-matching-icon captcha.
  const [challenge, setChallenge] = useState<StepUpCaptchaChallenge | null>(null);
  const [verifyingIcon, setVerifyingIcon] = useState<string | null>(null);
  const [captchaError, setCaptchaError] = useState<string | null>(null);

  const isSingle = target.mode === "single";

  const { data: preview, isLoading: previewLoading } = usePreviewPay(
    isSingle ? target.employeeId : undefined,
    period,
    isSingle && stage === "confirm"
  );

  async function handleCredentialSubmit() {
    setCredSubmitting(true);
    setCredError(null);
    try {
      const c = await stepUpPasswordInit(credMode === "password" ? { password } : { otp });
      setChallenge(c);
      setCaptchaError(null);
      setStage("captcha");
    } catch (err) {
      setCredError(err instanceof ApiError ? err.message : "Verification failed");
    } finally {
      setCredSubmitting(false);
    }
  }

  async function handleIconSelect(icon: string) {
    if (!challenge || verifyingIcon) return;
    setVerifyingIcon(icon);
    setCaptchaError(null);
    try {
      const { stepUpToken } = await stepUpCaptchaConfirm({ challengeId: challenge.challengeId, selectedIcon: icon });
      await runPayment(stepUpToken);
    } catch {
      // Challenge is single-use — burned server-side whether right or wrong.
      // The credential was already verified, so just fetch a fresh challenge.
      setCaptchaError("That wasn't quite right — here's a new one.");
      try {
        const fresh = await stepUpPasswordInit(credMode === "password" ? { password } : { otp });
        setChallenge(fresh);
      } catch {
        setChallenge(null);
        setStage("password");
        setCredError("Session expired. Please verify again.");
      }
    } finally {
      setVerifyingIcon(null);
    }
  }

  async function runPayment(stepUpToken: string) {
    setStage("processing");
    try {
      // Deliberate demo-UX floor: the simulated gateway resolves in ~50ms, so
      // without a minimum display time the processing UI would flash imperceptibly.
      const minDelay = new Promise((resolve) => setTimeout(resolve, 1200));

      if (target.mode === "single") {
        const [apiResult] = await Promise.all([
          payMutation.mutateAsync({ employeeId: target.employeeId, period, stepUpToken }),
          minDelay,
        ]);
        setResult({
          status: apiResult.transaction.status === "success" ? "success" : "failed",
          gatewayRefId: apiResult.transaction.gatewayRefId,
          message: apiResult.message,
        });
      } else {
        const [apiResult] = await Promise.all([payAllMutation.mutateAsync({ period, stepUpToken }), minDelay]);
        setResult({
          status: apiResult.failed > 0 ? "failed" : "success",
          summary: {
            succeeded: apiResult.succeeded,
            failed: apiResult.failed,
            alreadyPaid: apiResult.alreadyPaid,
            skipped: apiResult.skipped,
          },
        });
      }
      setStage("result");
    } catch (err) {
      if (err instanceof ApiError) toast.error(err.message);
      setStage("confirm");
    }
  }

  if (stage === "qr") {
    return (
      <>
        <DialogHeader>
          <DialogTitle>eSewa Payment</DialogTitle>
          <DialogDescription>Simulated sandbox gateway — no real money moves.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center gap-4 rounded-xl border bg-gradient-to-b from-emerald-500/10 to-transparent p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
            <QrCode className="size-4" /> eSewa
          </div>
          <PaymentQr seed={displayId} />
          <div className="grid w-full gap-1 text-center text-sm">
            <span className="text-muted-foreground">Amount to pay</span>
            <span className="text-lg font-semibold tabular-nums">
              {isSingle ? (preview ? formatCurrency(preview.net) : "—") : `${target.count} payment(s)`}
            </span>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => setStage("password")}>Pay Now</Button>
        </DialogFooter>
      </>
    );
  }

  if (stage === "password") {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Confirm it&apos;s you</DialogTitle>
          <DialogDescription>Re-authenticate to authorize this payment.</DialogDescription>
        </DialogHeader>

        <Tabs value={credMode} onValueChange={(v) => setCredMode(v as "password" | "otp")}>
          <TabsList className="w-full">
            <TabsTrigger value="password">Password</TabsTrigger>
            <TabsTrigger value="otp">Authenticator code</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="grid gap-1.5">
          {credMode === "password" ? (
            <>
              <Label htmlFor="pay-password">Password</Label>
              <Input
                id="pay-password"
                type="password"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleCredentialSubmit()}
              />
            </>
          ) : (
            <>
              <Label htmlFor="pay-otp">6-digit code</Label>
              <Input
                id="pay-otp"
                inputMode="numeric"
                maxLength={6}
                autoFocus
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleCredentialSubmit()}
              />
            </>
          )}
        </div>

        {credError ? <p className="text-sm text-destructive">{credError}</p> : null}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={credSubmitting}>
            Cancel
          </Button>
          <Button
            onClick={handleCredentialSubmit}
            disabled={credSubmitting || (credMode === "password" ? !password : otp.length !== 6)}
          >
            {credSubmitting ? <Spinner /> : null}
            Continue
          </Button>
        </DialogFooter>
      </>
    );
  }

  if (stage === "captcha" && challenge) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Quick check</DialogTitle>
          <DialogDescription>Prove you&apos;re human before this payment is authorized.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label>Click the matching icon</Label>
            <div className="flex items-center justify-center rounded-lg border bg-muted/40 py-6">
              {(() => {
                const TargetIcon = HUMAN_CHECK_ICONS[challenge.targetIcon];
                return TargetIcon ? <TargetIcon className="size-10 text-primary" strokeWidth={1.75} /> : null;
              })()}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {challenge.options.map((icon) => {
              const OptionIcon = HUMAN_CHECK_ICONS[icon];
              if (!OptionIcon) return null;
              const isVerifying = verifyingIcon === icon;
              return (
                <button
                  key={icon}
                  type="button"
                  disabled={verifyingIcon !== null}
                  onClick={() => handleIconSelect(icon)}
                  aria-label={`Select icon ${icon}`}
                  className="flex aspect-square items-center justify-center rounded-lg border bg-card transition hover:border-primary hover:bg-accent disabled:opacity-50"
                >
                  {isVerifying ? <Loader2 className="size-5 animate-spin text-muted-foreground" /> : <OptionIcon className="size-6" strokeWidth={1.75} />}
                </button>
              );
            })}
          </div>

          {captchaError ? <p className="text-sm text-destructive">{captchaError}</p> : null}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={verifyingIcon !== null}>
            Cancel
          </Button>
        </DialogFooter>
      </>
    );
  }

  if (stage === "processing") {
    return (
      <div className="flex flex-col items-center gap-4 py-6">
        <PaymentQr seed={displayId} />
        <p className="flex animate-pulse items-center gap-2 text-sm text-muted-foreground">
          <Spinner /> Processing payment via eSewa...
        </p>
      </div>
    );
  }

  if (stage === "result") {
    return (
      <>
        <DialogHeader>
          <DialogTitle>{result?.status === "success" ? "Payment complete" : "Payment issue"}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-2 text-sm">
          <StatusBadge status={result?.status ?? "pending"} />
          {result?.summary ? (
            <p className="text-muted-foreground">
              {result.summary.succeeded} paid · {result.summary.failed} failed · {result.summary.alreadyPaid} already paid ·{" "}
              {result.summary.skipped} skipped
            </p>
          ) : (
            <>
              {result?.gatewayRefId ? <p className="font-mono text-xs text-muted-foreground">{result.gatewayRefId}</p> : null}
              {result?.message ? <p className="text-muted-foreground">{result.message}</p> : null}
            </>
          )}
        </div>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {target.mode === "single" ? `Pay ${target.employeeName}` : `Pay all pending (${target.count})`}
        </DialogTitle>
        <DialogDescription>Net pay is calculated server-side from the employee&apos;s salary record and unpaid leave.</DialogDescription>
      </DialogHeader>

      {target.mode === "single" ? (
        <div className="grid gap-1.5 text-sm">
          {previewLoading ? (
            <Spinner />
          ) : preview ? (
            <div className="flex items-center justify-between rounded-lg border p-3">
              <span className="text-muted-foreground">Net pay for {period}</span>
              <span className="font-medium tabular-nums">{formatCurrency(preview.net)}</span>
            </div>
          ) : (
            <p className="text-muted-foreground">Unable to calculate net pay for this employee/period.</p>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          This attempts to pay every employee currently pending or failed for {period}. Each amount is recalculated
          server-side at payment time.
        </p>
      )}

      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={() => setStage("qr")} disabled={isSingle && (previewLoading || !preview)}>
          Confirm &amp; pay
        </Button>
      </DialogFooter>
    </>
  );
}
