"use client";

import { readApiError } from "./http";

export interface SessionUser {
  id: string;
  email: string;
}

export interface SessionProfile {
  fullName: string;
  city: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  defaultBudget: number;
}

export interface SessionResponse {
  user: SessionUser;
  profile: SessionProfile | null;
}

export type SessionStatus = "loading" | "authenticated" | "unauthenticated";

export function protectedRouteDecision(
  status: SessionStatus,
): "wait" | "redirect" | "render" {
  if (status === "loading") return "wait";
  if (status === "unauthenticated") return "redirect";
  return "render";
}

export async function fetchSession(): Promise<
  | { ok: true; data: SessionResponse }
  | { ok: false; status: number; error: string }
> {
  try {
    const response = await fetch("/api/auth/me", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    if (response.status === 401) {
      return {
        ok: false,
        status: 401,
        error: "Please sign in to continue.",
      };
    }
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: await readApiError(response),
      };
    }
    return { ok: true, data: (await response.json()) as SessionResponse };
  } catch {
    return {
      ok: false,
      status: 0,
      error: "The network request failed. Please check your connection.",
    };
  }
}

export async function logoutSession(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  try {
    const response = await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    if (!response.ok) {
      return { ok: false, error: await readApiError(response) };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "Could not log out. Please check your connection.",
    };
  }
}
