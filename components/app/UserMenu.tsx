"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "../auth/SessionProvider";

export function UserMenu() {
  const router = useRouter();
  const { user, profile, logout } = useSession();
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState("");

  async function handleLogout() {
    setError("");
    setLoggingOut(true);
    const result = await logout();
    setLoggingOut(false);
    if (!result.ok) {
      setError(result.error ?? "Could not log out.");
      return;
    }
    router.replace("/");
  }

  const initials =
    profile?.fullName
      ?.split(/\s+/)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || user?.email.slice(0, 2).toUpperCase() || "TG";

  return (
    <div className="flex items-center gap-3">
      {error && <span className="hidden text-xs text-red-700 lg:block">{error}</span>}
      <div className="hidden text-right sm:block">
        <p className="max-w-36 truncate text-sm font-bold text-stone-800">
          {profile?.fullName || "Twiggy User"}
        </p>
        <p className="max-w-36 truncate text-xs text-stone-500">{user?.email}</p>
      </div>
      <button
        type="button"
        onClick={handleLogout}
        disabled={loggingOut}
        className="grid h-10 w-10 place-items-center rounded-full bg-emerald-100 text-xs font-black text-emerald-800 outline-none transition hover:bg-emerald-200 focus-visible:ring-4 focus-visible:ring-emerald-100 disabled:cursor-not-allowed disabled:opacity-60"
        title={loggingOut ? "Logging out" : "Log out"}
        aria-label={loggingOut ? "Logging out" : "Log out"}
      >
        {loggingOut ? "..." : initials}
      </button>
    </div>
  );
}
