"use client";

import { useState, type AnimationEvent } from "react";
import Link from "next/link";
import { SuccessCheckmark } from "./SuccessCheckmark";

export function CartSuccessNotification({
  dishName,
  itemCount,
  onDismiss,
}: {
  dishName?: string;
  itemCount?: number;
  onDismiss: () => void;
}) {
  const [exiting, setExiting] = useState(false);

  function finishExit(event: AnimationEvent<HTMLElement>) {
    if (event.target === event.currentTarget && exiting) onDismiss();
  }

  function dismiss() {
    if (
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      onDismiss();
      return;
    }
    setExiting(true);
  }

  return (
    <section
      role="status"
      aria-live="polite"
      aria-atomic="true"
      onAnimationEnd={finishExit}
      className={`relative flex items-center gap-4 overflow-hidden rounded-2xl border border-emerald-200 bg-white p-4 pr-11 shadow-[0_14px_40px_rgba(23,60,42,.12)] ${
        exiting ? "success-notice-exit" : "success-notice-enter"
      }`}
    >
      <div className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-emerald-600 shadow-lg shadow-emerald-900/15">
        <SuccessCheckmark />
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-black text-[#17211b]">Added to your cart!</p>
        {dishName && (
          <p className="mt-0.5 truncate text-sm font-bold text-emerald-800">
            {dishName}
          </p>
        )}
        <p className="mt-1 text-xs text-stone-500">
          Ready for your next craving.
          {itemCount !== undefined &&
            ` Cart now has ${itemCount} ${itemCount === 1 ? "item" : "items"}.`}
        </p>
      </div>
      <Link
        href="/cart"
        aria-label="Open cart"
        className="cart-success-icon grid h-10 w-10 shrink-0 place-items-center rounded-xl text-emerald-700 transition hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 sm:h-12 sm:w-12"
      >
        <svg viewBox="0 0 32 32" className="h-8 w-8" fill="none" aria-hidden="true">
          <path
            d="M4 6h3l3.5 15h14l3-11H9"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="13" cy="26" r="1.5" fill="currentColor" />
          <circle cx="24" cy="26" r="1.5" fill="currentColor" />
        </svg>
      </Link>
      <button
        type="button"
        aria-label="Dismiss cart success"
        onClick={dismiss}
        className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full text-stone-400 transition hover:bg-stone-100 hover:text-stone-700 focus-visible:outline-2 focus-visible:outline-emerald-700"
      >
        <span aria-hidden="true">×</span>
      </button>
    </section>
  );
}
