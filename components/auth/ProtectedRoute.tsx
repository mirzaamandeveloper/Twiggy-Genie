"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "./SessionProvider";
import { protectedRouteDecision } from "../../lib/client/session";

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { status } = useSession();

  useEffect(() => {
    if (protectedRouteDecision(status) === "redirect") router.replace("/login");
  }, [status, router]);

  if (status === "loading") {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div
          className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-200 border-t-emerald-700"
          aria-label="Loading session"
          role="status"
        />
      </div>
    );
  }

  if (status !== "authenticated") return null;
  return <>{children}</>;
}
