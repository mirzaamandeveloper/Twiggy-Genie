"use client";

import { useState } from "react";
import type { MenuDish } from "../../lib/client/commerce";

export function DishCard({
  dish,
  restaurantOpen,
  onAdd,
}: {
  dish: MenuDish;
  restaurantOpen: boolean;
  onAdd: (dish: MenuDish) => Promise<void>;
}) {
  const [submitting, setSubmitting] = useState(false);

  async function handleAdd() {
    setSubmitting(true);
    try {
      await onAdd(dish);
    } finally {
      setSubmitting(false);
    }
  }

  const vegLabel =
    dish.vegType === "veg"
      ? "Vegetarian"
      : dish.vegType === "egg"
        ? "Egg"
        : "Non-vegetarian";

  return (
    <article className="rounded-[1.5rem] border border-stone-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-black text-[#17211b]">{dish.name}</h3>
            <span
              className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ${
                dish.vegType === "veg"
                  ? "bg-emerald-50 text-emerald-800"
                  : dish.vegType === "egg"
                    ? "bg-amber-50 text-amber-800"
                    : "bg-red-50 text-red-800"
              }`}
            >
              {vegLabel}
            </span>
          </div>
          <p className="mt-2 text-sm font-black text-emerald-800">
            ₹{dish.price}
          </p>
        </div>
        <span className="shrink-0 text-xs font-bold text-stone-500">
          ★ {dish.rating.toFixed(1)}
        </span>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-3 text-xs text-stone-600 sm:grid-cols-3">
        <div>
          <dt className="text-stone-400">Spice</dt>
          <dd className="mt-1 font-bold">{dish.spiceLevel}/5</dd>
        </div>
        <div>
          <dt className="text-stone-400">Prep</dt>
          <dd className="mt-1 font-bold">{dish.prepMinutes} min</dd>
        </div>
        <div>
          <dt className="text-stone-400">Jain</dt>
          <dd className="mt-1 font-bold">{dish.jainFriendly ? "Friendly" : "Not marked"}</dd>
        </div>
      </dl>
      {dish.allergens.length > 0 && (
        <p className="mt-4 text-xs leading-5 text-stone-500">
          Allergens: {dish.allergens.join(", ")}
        </p>
      )}
      <button
        type="button"
        onClick={handleAdd}
        disabled={submitting || !restaurantOpen}
        className="mt-5 min-h-11 w-full rounded-2xl bg-emerald-700 px-4 text-sm font-bold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-stone-300"
      >
        {!restaurantOpen
          ? "Restaurant closed"
          : submitting
            ? "Adding..."
            : "Add to cart"}
      </button>
    </article>
  );
}
