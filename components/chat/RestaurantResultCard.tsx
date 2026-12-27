import Link from "next/link";
import type { RestaurantToolResult } from "../../lib/client/chat";
import { RestaurantAvailabilityBadge } from "../restaurants/RestaurantAvailabilityBadge";

export function RestaurantResultCard({
  restaurant,
}: {
  restaurant: RestaurantToolResult;
}) {
  const validRestaurantId =
    restaurant.id &&
    restaurant.id.length <= 32 &&
    !/[\u0000-\u001F\u007F]/.test(restaurant.id)
      ? restaurant.id
      : null;

  const card = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-black text-[#17211b]">{restaurant.name}</h3>
          <p className="mt-1 text-xs leading-5 text-stone-500">
            {[restaurant.cuisine, restaurant.city].filter(Boolean).join(" · ") ||
              "Restaurant"}
          </p>
        </div>
        {restaurant.rating !== undefined && (
          <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-black text-amber-800">
            ★ {restaurant.rating.toFixed(1)}
          </span>
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        {restaurant.priceBand !== undefined && (
          <span className="rounded-full bg-stone-100 px-2.5 py-1 font-bold text-stone-600">
            {"₹".repeat(restaurant.priceBand)}
          </span>
        )}
        <RestaurantAvailabilityBadge openNow={restaurant.openNow} />
        {restaurant.estimatedMinutes !== undefined &&
          restaurant.estimatedMinutes !== null && (
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-bold text-emerald-800">
              {restaurant.estimatedMinutes} min
            </span>
          )}
      </div>
      <span className="mt-4 inline-flex min-h-11 items-center rounded-xl border border-emerald-200 px-3 text-xs font-bold text-emerald-800">
        View menu
      </span>
    </>
  );

  if (!validRestaurantId) {
    return (
      <article className="rounded-2xl border border-stone-200 bg-white p-4">
        {card}
      </article>
    );
  }

  return (
    <Link
      href={`/restaurants/${encodeURIComponent(validRestaurantId)}`}
      aria-label={`View menu for ${restaurant.name}`}
      className="block rounded-2xl border border-stone-200 bg-white p-4 transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-[0_12px_30px_rgba(36,56,43,.08)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
    >
      {card}
    </Link>
  );
}
