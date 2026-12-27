"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "../../../components/app/AppShell";
import { useSession } from "../../../components/auth/SessionProvider";
import { isProfileComplete } from "../../../lib/client/profile";

const upcoming = [
  { title: "AI Chat", text: "Talk with Twiggy, explore a craving and see tool activity.", label: "Coming next" },
  { title: "Restaurants", text: "Browse nearby matches and open restaurant menus.", label: "Stage 4.3" },
  { title: "Cart", text: "Review quantities, totals and order preview.", label: "Stage 4.4" },
];

export default function DashboardPage() {
  const router = useRouter();
  const { profile, user, status } = useSession();
  const firstName = profile?.fullName?.trim().split(/\s+/)[0] || "there";

  useEffect(() => {
    if (
      status === "authenticated" &&
      (profile === null || !isProfileComplete(profile))
    ) {
      router.replace("/profile/onboarding");
    }
  }, [profile, router, status]);

  return (
    <AppShell title="Dashboard">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <section className="relative overflow-hidden rounded-[2rem] bg-[#173c2a] px-6 py-8 text-white shadow-[0_24px_60px_rgba(36,56,43,.12)] sm:px-9 sm:py-10">
          <div className="absolute -right-20 -top-24 h-64 w-64 rounded-full bg-emerald-400/10" />
          <div className="relative max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-300">
              Twiggy Genie dashboard
            </p>
            <h2 className="mt-4 text-3xl font-black tracking-tight sm:text-4xl">
              Good to see you, {firstName}.
            </h2>
            <p className="mt-4 max-w-xl leading-7 text-emerald-50/75">
              Your account is ready. The conversational discovery, restaurant and order experience is arriving in the next focused P4 stages.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link
                href="/"
                className="inline-flex min-h-11 items-center rounded-full bg-white px-5 text-sm font-bold text-emerald-900 transition hover:bg-emerald-50"
              >
                Visit landing page
              </Link>
              <span className="inline-flex min-h-11 items-center rounded-full border border-emerald-300/30 px-5 text-sm font-bold text-emerald-100">
                Session active
              </span>
            </div>
          </div>
        </section>

        <section className="mt-6 grid gap-4 md:grid-cols-3">
          {upcoming.map((item) => (
            <article key={item.title} className="rounded-[1.5rem] border border-stone-200 bg-white p-5 shadow-sm">
              <span className="inline-flex rounded-full bg-stone-100 px-3 py-1 text-[10px] font-black uppercase tracking-[0.14em] text-stone-500">
                {item.label}
              </span>
              <h3 className="mt-5 font-black text-[#17211b]">{item.title}</h3>
              <p className="mt-2 text-sm leading-6 text-stone-600">{item.text}</p>
            </article>
          ))}
        </section>

        <section className="mt-6 grid gap-4 sm:grid-cols-2">
          <article className="rounded-[1.5rem] border border-stone-200 bg-white p-5 shadow-sm">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-stone-400">
              Signed in as
            </p>
            <p className="mt-3 font-bold text-stone-800">{user?.email}</p>
          </article>
          <article className="rounded-[1.5rem] border border-stone-200 bg-white p-5 shadow-sm">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-stone-400">
              Profile
            </p>
            <p className="mt-3 font-bold text-stone-800">
              {profile ? `${profile.diet} preference` : "Profile ready"}
            </p>
          </article>
        </section>
      </div>
    </AppShell>
  );
}
