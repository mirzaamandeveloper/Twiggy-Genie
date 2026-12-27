import type { ReactNode } from "react";
import Link from "next/link";

export function AuthCard({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="grid min-h-screen bg-[#f7f8f5] lg:grid-cols-[.92fr_1.08fr]">
      <section className="relative hidden overflow-hidden bg-[#173c2a] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -left-28 -top-28 h-80 w-80 rounded-full bg-emerald-400/10" />
        <div className="absolute -bottom-24 right-[-80px] h-96 w-96 rounded-full bg-amber-300/10" />
        <Link href="/" className="relative flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-emerald-500 text-sm font-black">
            TG
          </span>
          <span className="font-bold tracking-tight">Twiggy Genie</span>
        </Link>
        <div className="relative max-w-md">
          <p className="text-sm font-bold uppercase tracking-[0.18em] text-emerald-300">
            A thoughtful way to order
          </p>
          <p className="mt-5 text-4xl font-black leading-tight">
            Discover your next favorite meal with confidence.
          </p>
          <p className="mt-5 max-w-sm leading-7 text-emerald-50/75">
            Your preferences, cart and approvals stay in one calm, secure experience.
          </p>
        </div>
        <p className="relative text-xs text-emerald-100/60">
          Simple. Personal. Explicitly approved.
        </p>
      </section>
      <section className="flex items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <Link
            href="/"
            className="mb-8 flex items-center gap-3 lg:hidden"
            aria-label="Twiggy Genie home"
          >
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-emerald-700 text-sm font-black text-white">
              TG
            </span>
            <span className="font-bold">Twiggy Genie</span>
          </Link>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-700">
            {eyebrow}
          </p>
          <h1 className="mt-3 text-3xl font-black tracking-tight text-[#17211b] sm:text-4xl">
            {title}
          </h1>
          <p className="mt-3 text-sm leading-6 text-stone-600">{description}</p>
          <div className="mt-8">{children}</div>
        </div>
      </section>
    </main>
  );
}
