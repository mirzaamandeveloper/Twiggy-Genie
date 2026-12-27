"use client";

import Link from "next/link";
import { useSession } from "../components/auth/SessionProvider";

const features = [
  {
    title: "Tell us the craving",
    text: "Describe your mood, diet or next meal in natural language.",
  },
  {
    title: "Discover thoughtfully",
    text: "Restaurant and menu options stay aligned with your saved preferences.",
  },
  {
    title: "Approve every order",
    text: "Preview totals and review explicit approval before anything is placed.",
  },
];

export default function Home() {
  const { status } = useSession();

  return (
    <main className="min-h-screen overflow-hidden bg-[#f7f8f5] text-[#17211b]">
      <nav className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8 lg:px-10">
        <Link href="/" className="flex items-center gap-3" aria-label="Twiggy Genie home">
          <span className="grid h-10 w-10 place-items-center rounded-2xl bg-emerald-600 text-lg font-black text-white shadow-[0_10px_30px_rgba(5,150,105,.18)]">
            TG
          </span>
          <span className="text-lg font-bold tracking-tight">Twiggy Genie</span>
        </Link>
        <div className="flex items-center gap-2">
          {status === "authenticated" ? (
            <Link
              href="/dashboard"
              className="rounded-full bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            >
              Open dashboard
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                className="hidden rounded-full px-4 py-2.5 text-sm font-bold text-stone-700 transition hover:bg-white sm:inline-flex"
              >
                Log in
              </Link>
              <Link
                href="/register"
                className="rounded-full bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
              >
                Get started
              </Link>
            </>
          )}
        </div>
      </nav>

      <section className="mx-auto grid max-w-7xl items-center gap-12 px-5 pb-16 pt-10 sm:px-8 sm:pt-16 lg:grid-cols-[1.05fr_.95fr] lg:px-10 lg:pb-24 lg:pt-20">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-white px-3 py-1.5 text-xs font-bold uppercase tracking-[0.16em] text-emerald-800 shadow-sm">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Your conversational food guide
          </div>
          <h1 className="mt-7 max-w-3xl text-5xl font-black leading-[1.02] tracking-tight text-[#17211b] sm:text-6xl lg:text-[72px]">
            Tell Twiggy
            <span className="block text-emerald-700">what you&apos;re craving.</span>
          </h1>
          <p className="mt-7 max-w-xl text-lg leading-8 text-stone-600 sm:text-xl">
            Discover the right food, build your cart and review every order with
            a calmer, more conversational experience.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            {status === "authenticated" ? (
              <Link
                href="/dashboard"
                className="inline-flex min-h-12 items-center justify-center rounded-full bg-emerald-700 px-7 text-sm font-bold text-white shadow-[0_16px_40px_rgba(5,150,105,.22)] transition hover:-translate-y-0.5 hover:bg-emerald-800"
              >
                Open Genie dashboard
              </Link>
            ) : (
              <Link
                href="/register"
                className="inline-flex min-h-12 items-center justify-center rounded-full bg-emerald-700 px-7 text-sm font-bold text-white shadow-[0_16px_40px_rgba(5,150,105,.22)] transition hover:-translate-y-0.5 hover:bg-emerald-800"
              >
                Get started
              </Link>
            )}
            <Link
              href="/login"
              className="inline-flex min-h-12 items-center justify-center rounded-full border border-stone-300 bg-white px-7 text-sm font-bold text-stone-800 shadow-sm transition hover:border-stone-400"
            >
              I already have an account
            </Link>
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-xl">
          <div className="absolute -left-8 top-16 h-32 w-32 rounded-full bg-amber-200/50 blur-3xl" />
          <div className="absolute -right-6 bottom-10 h-40 w-40 rounded-full bg-emerald-200/60 blur-3xl" />
          <div className="float-soft relative rounded-[2rem] border border-white/80 bg-white p-4 shadow-[0_30px_80px_rgba(36,56,43,.14)]">
            <div className="rounded-[1.5rem] bg-[#eef5ed] p-5 sm:p-7">
              <div className="flex items-center gap-3">
                <div className="grid h-11 w-11 place-items-center rounded-2xl bg-emerald-700 text-sm font-black text-white">TG</div>
                <div>
                  <p className="font-bold">Twiggy Genie</p>
                  <p className="text-xs text-stone-500">Online and ready to help</p>
                </div>
              </div>
              <div className="mt-6 space-y-3">
                <div className="ml-auto max-w-[82%] rounded-2xl rounded-br-md bg-emerald-700 px-4 py-3 text-sm text-white">
                  I want a light vegetarian dinner under ₹500.
                </div>
                <div className="max-w-[88%] rounded-2xl rounded-bl-md border border-emerald-100 bg-white px-4 py-3 text-sm leading-6 text-stone-700 shadow-sm">
                  I found a few good matches. Want a menu with Jain-friendly or mild dishes?
                </div>
              </div>
              <div className="mt-5 flex gap-2 overflow-hidden">
                {["Light dinner", "Vegetarian", "Under ₹500"].map((prompt) => (
                  <span key={prompt} className="whitespace-nowrap rounded-full border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-800">
                    {prompt}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="border-y border-stone-200/80 bg-white">
        <div className="mx-auto grid max-w-7xl gap-px bg-stone-200 md:grid-cols-3">
          {features.map((feature, index) => (
            <article key={feature.title} className="bg-white px-6 py-8 sm:px-8">
              <span className="grid h-9 w-9 place-items-center rounded-full bg-emerald-50 text-sm font-black text-emerald-800">
                0{index + 1}
              </span>
              <h2 className="mt-5 font-bold text-[#17211b]">{feature.title}</h2>
              <p className="mt-2 text-sm leading-6 text-stone-600">{feature.text}</p>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
