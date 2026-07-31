"use client";

import { createContext, useContext, useEffect, useRef, useState, useCallback } from "react";
import { tokenStore } from "@/lib/api/token-store";
import * as authApi from "@/lib/api/auth";
import type { AuthUser } from "@/lib/api/types";

type AuthStatus = "loading" | "authenticated" | "unauthenticated";

export type LoginResult =
  | { status: "authenticated" }
  | { status: "human_check"; challengeId: string; targetIcon: string; options: string[] };

interface AuthContextValue {
  user: AuthUser | null;
  status: AuthStatus;
  login: (email: string, password: string, captchaToken?: string) => Promise<LoginResult>;
  completeHumanCheck: (challengeId: string, selectedIcon: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  // Refresh tokens rotate on every use (see backend rotateTokenPair) and a reused
  // jti gets its whole session revoked as reuse detection. React Strict Mode
  // double-invokes mount effects in dev, so without this guard two concurrent
  // bootstrap() calls race for the same refresh token and the loser nukes the
  // session that the winner just established.
  const bootstrapInFlight = useRef<Promise<void> | null>(null);

  const bootstrap = useCallback(() => {
    if (bootstrapInFlight.current) return bootstrapInFlight.current;

    const promise = (async () => {
      try {
        const data = await authApi.refresh();
        tokenStore.set(data.accessToken);
        setUser(data.user);
        setStatus("authenticated");
      } catch {
        tokenStore.set(null);
        setUser(null);
        setStatus("unauthenticated");
      } finally {
        bootstrapInFlight.current = null;
      }
    })();

    bootstrapInFlight.current = promise;
    return promise;
  }, []);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  const login = useCallback(async (email: string, password: string, captchaToken?: string): Promise<LoginResult> => {
    const data = await authApi.login(email, password, captchaToken);
    if ("requiresHumanCheck" in data) {
      return { status: "human_check", challengeId: data.challengeId, targetIcon: data.targetIcon, options: data.options };
    }
    tokenStore.set(data.accessToken);
    setUser(data.user);
    setStatus("authenticated");
    return { status: "authenticated" };
  }, []);

  const completeHumanCheck = useCallback(async (challengeId: string, selectedIcon: string) => {
    const data = await authApi.verifyHumanCheck(challengeId, selectedIcon);
    tokenStore.set(data.accessToken);
    setUser(data.user);
    setStatus("authenticated");
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // best-effort — clear client state regardless
    }
    tokenStore.set(null);
    setUser(null);
    setStatus("unauthenticated");
  }, []);

  return (
    <AuthContext.Provider value={{ user, status, login, completeHumanCheck, logout, refreshUser: bootstrap }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
