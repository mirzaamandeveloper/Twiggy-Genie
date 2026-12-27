"use client";

import type { CartView } from "../../lib/client/commerce";

export function CartLineItem({
  item,
  busy,
  onIncrease,
  onDecrease,
  onRemove,
}: {
  item: CartView["items"][number];
  busy: boolean;
  onIncrease: () => void;
  onDecrease: () => void;
  onRemove: () => void;
}) {
  return (
    <article className="rounded-[1.5rem] border border-stone-200 bg-white p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-black text-[#17211b]">{item.name}</h2>
          <p className="mt-1 text-sm text-stone-500">
            ₹{item.unitPrice} each
          </p>
        </div>
        <p className="shrink-0 font-black text-emerald-800">
          ₹{item.lineTotal}
        </p>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-grid grid-cols-[44px_44px_44px] overflow-hidden rounded-xl border border-stone-300"
          aria-label={`Quantity for ${item.name}`}
        >
          <button
            type="button"
            onClick={onDecrease}
            disabled={busy}
            className="min-h-11 text-lg font-bold text-stone-700 disabled:cursor-not-allowed disabled:opacity-40"
            aria-label={`Decrease ${item.name} quantity`}
          >
            −
          </button>
          <span
            className="grid min-h-11 place-items-center border-x border-stone-300 text-sm font-black"
            aria-live="polite"
          >
            {item.quantity}
          </span>
          <button
            type="button"
            onClick={onIncrease}
            disabled={busy}
            className="min-h-11 text-lg font-bold text-stone-700 disabled:cursor-not-allowed disabled:opacity-40"
            aria-label={`Increase ${item.name} quantity`}
          >
            +
          </button>
        </div>
        <button
          type="button"
          onClick={onRemove}
          disabled={busy}
          className="min-h-11 rounded-xl px-3 text-sm font-bold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Remove
        </button>
      </div>
    </article>
  );
}
