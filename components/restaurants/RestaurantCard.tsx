import Link from "next/link";
import type { RestaurantSearchResult } from "../../lib/client/commerce";
import { RestaurantAvailabilityBadge } from "./RestaurantAvailabilityBadge";

export function RestaurantCard({
  restaurant,
}: {
  restaurant: RestaurantSearchResult;
}) {
  return (
    <article className="group overflow-hidden rounded-[1.75rem] border border-stone-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-[0_18px_50px_rgba(36,56,43,.08)]">
      <div className="h-28 bg-[linear-gradient(135deg,#ecfdf5,#fef3c7)]">
        <div className="flex h-full items-end justify-between p-5">
          <RestaurantAvailabilityBadge openNow={restaurant.openNow} />
          <span className="rounded-full border border-white/80 bg-white/90 px-3 py-1 text-xs font-black text-stone-800">
            ★ {restaurant.rating.toFixed(1)}
          </span>
        </div>
      </div>
      <div className="p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-black text-[#17211b]">
              {restaurant.name}
            </h2>
            <p className="mt-1 text-sm text-stone-500">
              {restaurant.cuisine} · {restaurant.city}
            </p>
          </div>
          <span className="shrink-0 rounded-xl bg-stone-100 px-2.5 py-1.5 text-xs font-black text-stone-700">
            {"₹".repeat(restaurant.priceBand)}
          </span>
        </div>
        <div className="mt-5 flex items-end justify-between gap-3">
          <div>
            <p className="text-xs text-stone-400">Matching dish from</p>
            <p className="mt-1 font-black text-emerald-800">
              ₹{restaurant.lowestMatchingDishPrice}
            </p>
          </div>
          {restaurant.estimatedDelivery.available &&
          restaurant.estimatedDelivery.minutes !== null ? (
            <p className="text-xs font-bold text-stone-500">
              {restaurant.estimatedDelivery.minutes} min
            </p>
          ) : (
            <p className="text-xs font-bold text-stone-400">ETA unavailable</p>
          )}
        </div>
        <Link
          href={`/restaurants/${encodeURIComponent(restaurant.id)}`}
          className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-sm font-bold text-emerald-800 transition hover:border-emerald-300 hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
        >
          View menu
        </Link>
      </div>
    </article>
  );
}
