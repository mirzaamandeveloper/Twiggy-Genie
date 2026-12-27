"use client";

import { useEffect, useRef } from "react";

export function CancelOrderDialog({
  open,
  orderNumber,
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  orderNumber: string;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const keepButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    keepButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [open, busy, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-stone-950/35 px-4 py-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-order-title"
    >
      <div className="w-full max-w-md rounded-[1.75rem] border border-stone-200 bg-white p-6 shadow-2xl">
        <p className="text-xs font-black uppercase tracking-[0.14em] text-red-700">
          Cancel order
        </p>
        <h2
          id="cancel-order-title"
          className="mt-3 text-xl font-black text-[#17211b]"
        >
          Cancel {orderNumber}?
        </h2>
        <p className="mt-3 text-sm leading-6 text-stone-600">
          This action cannot be undone. Cancellation is available only while
          the order is placed or accepted.
        </p>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            ref={keepButtonRef}
            type="button"
            onClick={onClose}
            disabled={busy}
            className="min-h-11 rounded-2xl border border-stone-300 px-4 text-sm font-bold text-stone-700 disabled:opacity-50"
          >
            Keep order
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="min-h-11 rounded-2xl bg-red-700 px-4 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? "Cancelling..." : "Cancel order"}
          </button>
        </div>
      </div>
    </div>
  );
}
