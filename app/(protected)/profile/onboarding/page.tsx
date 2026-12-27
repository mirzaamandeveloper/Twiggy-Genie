"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "../../../../components/app/AppShell";
import { ProfileForm } from "../../../../components/profile/ProfileForm";
import { fetchProfile, isProfileComplete } from "../../../../lib/client/profile";
import type { SessionProfile } from "../../../../lib/client/session";

export default function OnboardingPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<SessionProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void fetchProfile().then((result) => {
      if (!active) return;
      if (result.ok) {
        setProfile(result.profile);
        if (isProfileComplete(result.profile)) {
          router.replace("/dashboard");
        }
      } else {
        setError(result.error);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [router]);

  return (
    <AppShell title="Set up your profile">
      <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <section className="rounded-[2rem] border border-stone-200 bg-white p-5 shadow-sm sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-700">
                Quick setup
              </p>
              <h2 className="mt-3 text-2xl font-black tracking-tight text-[#17211b] sm:text-3xl">
                Personalize Twiggy
              </h2>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-stone-600">
                Add your basics, preferences and optional delivery details.
              </p>
            </div>
            <Link
              href="/profile"
              className="hidden min-h-11 items-center rounded-full border border-stone-300 px-4 text-sm font-bold text-stone-700 sm:inline-flex"
            >
              Edit profile
            </Link>
          </div>
          {loading ? (
            <div className="mt-8 flex min-h-40 items-center justify-center">
              <div
                className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-200 border-t-emerald-700"
                role="status"
                aria-label="Loading profile"
              />
            </div>
          ) : error ? (
            <div
              role="alert"
              className="mt-8 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {error}
            </div>
          ) : (
            <div className="mt-8">
              <ProfileForm initialProfile={profile} mode="onboarding" />
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
