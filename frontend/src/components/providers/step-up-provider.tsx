"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { verifyStepUp } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { Spinner } from "@/components/shared/spinner";

interface StepUpContextValue {
  requestStepUp: (reason?: string) => Promise<string>;
}

const StepUpContext = createContext<StepUpContextValue | null>(null);

export function StepUpProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string | undefined>();
  const [mode, setMode] = useState<"password" | "otp">("password");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resolverRef = useRef<{ resolve: (token: string) => void; reject: (err: unknown) => void } | null>(null);

  const requestStepUp = useCallback((r?: string) => {
    setReason(r);
    setPassword("");
    setOtp("");
    setError(null);
    setMode("password");
    setOpen(true);
    return new Promise<string>((resolve, reject) => {
      resolverRef.current = { resolve, reject };
    });
  }, []);

  function handleCancel() {
    resolverRef.current?.reject(new Error("Step-up verification cancelled"));
    setOpen(false);
  }

  async function handleConfirm() {
    setSubmitting(true);
    setError(null);
    try {
      const { stepUpToken } = await verifyStepUp(mode === "password" ? { password } : { otp });
      resolverRef.current?.resolve(stepUpToken);
      setOpen(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Verification failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <StepUpContext.Provider value={{ requestStepUp }}>
      {children}
      <Dialog open={open} onOpenChange={(o) => !o && handleCancel()}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <div className="mb-1 flex size-9 items-center justify-center rounded-full bg-primary/10 text-primary">
              <ShieldCheck className="size-4.5" />
            </div>
            <DialogTitle>Confirm it&apos;s you</DialogTitle>
            <DialogDescription>
              {reason ?? "This is a sensitive action and requires re-authentication, even within an active session."}
            </DialogDescription>
          </DialogHeader>

          <Tabs value={mode} onValueChange={(v) => setMode(v as "password" | "otp")}>
            <TabsList className="w-full">
              <TabsTrigger value="password">Password</TabsTrigger>
              <TabsTrigger value="otp">Authenticator code</TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="grid gap-1.5">
            {mode === "password" ? (
              <>
                <Label htmlFor="stepup-password">Password</Label>
                <Input
                  id="stepup-password"
                  type="password"
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleConfirm()}
                />
              </>
            ) : (
              <>
                <Label htmlFor="stepup-otp">6-digit code</Label>
                <Input
                  id="stepup-otp"
                  inputMode="numeric"
                  maxLength={6}
                  autoFocus
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleConfirm()}
                />
              </>
            )}
          </div>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          <DialogFooter>
            <Button variant="outline" onClick={handleCancel} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={handleConfirm} disabled={submitting || (mode === "password" ? !password : otp.length !== 6)}>
              {submitting ? <Spinner /> : null}
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </StepUpContext.Provider>
  );
}

export function useStepUp(): StepUpContextValue {
  const ctx = useContext(StepUpContext);
  if (!ctx) throw new Error("useStepUp must be used within a StepUpProvider");
  return ctx;
}
