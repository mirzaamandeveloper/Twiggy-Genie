"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  fetchSession,
  logoutSession,
  type SessionProfile,
  type SessionStatus,
  type SessionUser,
} from "../../lib/client/session";

interface SessionContextValue {
  status: SessionStatus;
  user: SessionUser | null;
  profile: SessionProfile | null;
  error: string | null;
  refreshSession: () => Promise<void>;
  logout: () => Promise<{ ok: boolean; error?: string }>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [user, setUser] = useState<SessionUser | null>(null);
  const [profile, setProfile] = useState<SessionProfile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshSession = useCallback(async () => {
    setStatus("loading");
    setError(null);
    const result = await fetchSession();
    if (result.ok) {
      setUser(result.data.user);
      setProfile(result.data.profile);
      setStatus("authenticated");
      return;
    }
    setUser(null);
    setProfile(null);
    setStatus("unauthenticated");
    if (result.status !== 401) setError(result.error);
  }, []);

  useEffect(() => {
    let active = true;
    void fetchSession().then((result) => {
      if (!active) return;
      if (result.ok) {
        setUser(result.data.user);
        setProfile(result.data.profile);
        setStatus("authenticated");
        return;
      }
      setUser(null);
      setProfile(null);
      setStatus("unauthenticated");
      if (result.status !== 401) setError(result.error);
    });
    return () => {
      active = false;
    };
  }, []);

  const logout = useCallback(async () => {
    const result = await logoutSession();
    if (!result.ok) return { ok: false, error: result.error };
    setUser(null);
    setProfile(null);
    setError(null);
    setStatus("unauthenticated");
    return { ok: true };
  }, []);

  const value = useMemo(
    () => ({ status, user, profile, error, refreshSession, logout }),
    [status, user, profile, error, refreshSession, logout],
  );

  return (
    <SessionContext.Provider value={value}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) {
    throw new Error("useSession must be used inside SessionProvider.");
  }
  return context;
}
