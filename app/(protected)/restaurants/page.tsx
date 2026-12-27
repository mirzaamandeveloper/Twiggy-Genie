"use client";

import { useEffect, useMemo, useState } from "react";
import { AppShell } from "../../../components/app/AppShell";
import { RestaurantCard } from "../../../components/restaurants/RestaurantCard";
import {
  fetchCart,
  fetchRestaurants,
  type CartView,
  type RestaurantFilters,
  type RestaurantSearchResponse,
} from "../../../lib/client/commerce";
import { useSession } from "../../../components/auth/SessionProvider";

const defaultFilters: RestaurantFilters = {
  city: "",
  cuisine: "",
  open: "",
  minRating: "",
  priceBand: "",
  diet: "",
  allergens: [],
  maxBudget: "",
  maxEtaMinutes: "",
  page: 1,
  limit: 12,
};

export default function RestaurantsPage() {
  const { profile } = useSession();
  const [filters, setFilters] = useState<RestaurantFilters>(defaultFilters);
  const [allergenText, setAllergenText] = useState("");
  const [result, setResult] = useState<RestaurantSearchResponse | null>(null);
  const [cart, setCart] = useState<CartView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const profileDefaults = useMemo(
    () => ({
      city: profile?.city,
      diet: profile?.diet,
      allergens: profile?.allergens,
      defaultBudget: profile?.defaultBudget,
      latitude: profile?.latitude,
      longitude: profile?.longitude,
    }),
    [profile],
  );

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetchRestaurants(filters, profileDefaults),
      fetchCart(),
    ]).then(([restaurantResult, cartResult]) => {
      if (!active) return;
      if (restaurantResult.ok) {
        setResult(restaurantResult.data);
      } else {
        setError(restaurantResult.error);
        setResult(null);
      }
      if (cartResult.ok) setCart(cartResult.cart);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [filters, profileDefaults]);

  function setFilter<K extends keyof RestaurantFilters>(
    key: K,
    value: RestaurantFilters[K],
  ) {
    setLoading(true);
    setError("");
    setFilters((current) => ({
      ...current,
      [key]: value,
      page: key === "page" ? (value as number) : 1,
    }));
  }

  function resetFilters() {
    setLoading(true);
    setError("");
    setAllergenText(profile?.allergens.join(", ") ?? "");
    setFilters({
      ...defaultFilters,
      city: profile?.city || "",
      diet: profile?.diet || "",
      allergens: profile?.allergens ?? [],
      maxBudget:
        profile?.defaultBudget !== undefined
          ? profile.defaultBudget.toString()
          : "",
    });
  }

  const totalPages =
    result && result.limit > 0
      ? Math.max(1, Math.ceil(result.total / result.limit))
      : 1;

  return (
    <AppShell title="Restaurants">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-700">
              Discover
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-[#17211b]">
              Find your next meal
            </h1>
          </div>
          <div className="inline-flex min-h-11 items-center rounded-2xl border border-emerald-200 bg-emerald-50 px-4 text-sm font-bold text-emerald-800">
            Cart: {cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0}
            {" · "}₹{cart?.total ?? 0}
          </div>
        </div>

        <section className="mt-6 rounded-[1.75rem] border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <div>
              <label htmlFor="restaurant-city" className="text-xs font-bold text-stone-600">
                City
              </label>
              <input
                id="restaurant-city"
                value={filters.city}
                onChange={(event) => setFilter("city", event.target.value)}
                className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
              />
            </div>
            <div>
              <label htmlFor="restaurant-cuisine" className="text-xs font-bold text-stone-600">
                Cuisine
              </label>
              <input
                id="restaurant-cuisine"
                value={filters.cuisine}
                onChange={(event) => setFilter("cuisine", event.target.value)}
                className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
              />
            </div>
            <div>
              <label htmlFor="restaurant-diet" className="text-xs font-bold text-stone-600">
                Dietary preference
              </label>
              <select
                id="restaurant-diet"
                value={filters.diet}
                onChange={(event) =>
                  setFilter(
                    "diet",
                    event.target.value as RestaurantFilters["diet"],
                  )
                }
                className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
              >
                <option value="">Saved preference</option>
                <option value="veg">Vegetarian</option>
                <option value="jain">Jain</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-vegetarian</option>
              </select>
            </div>
            <div>
              <label htmlFor="restaurant-allergens" className="text-xs font-bold text-stone-600">
                Exclude allergens
              </label>
              <input
                id="restaurant-allergens"
                value={allergenText}
                onChange={(event) => {
                  setLoading(true);
                  setError("");
                  setAllergenText(event.target.value);
                  setFilters((current) => ({
                    ...current,
                    allergens: Array.from(
                      new Set(
                        event.target.value
                          .split(",")
                          .map((value) =>
                            value.trim().toLowerCase().replace(/\s+/g, "_"),
                          )
                          .filter((value) =>
                            /^[a-z][a-z0-9_-]*$/.test(value),
                          ),
                      ),
                    ),
                    page: 1,
                  }));
                }}
                placeholder="peanut, dairy"
                className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
              />
            </div>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-5">
            <div>
              <label htmlFor="restaurant-open" className="text-xs font-bold text-stone-600">
                Availability
              </label>
              <select
                id="restaurant-open"
                value={filters.open}
                onChange={(event) =>
                  setFilter("open", event.target.value as RestaurantFilters["open"])
                }
                className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
              >
                <option value="">Any</option>
                <option value="true">Open only</option>
                <option value="false">Closed only</option>
              </select>
            </div>
            <div>
              <label htmlFor="restaurant-rating" className="text-xs font-bold text-stone-600">
                Minimum rating
              </label>
              <input
                id="restaurant-rating"
                type="number"
                min="0"
                max="5"
                step="0.1"
                value={filters.minRating}
                onChange={(event) => setFilter("minRating", event.target.value)}
                className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
              />
            </div>
            <div>
              <label htmlFor="restaurant-price" className="text-xs font-bold text-stone-600">
                Price band
              </label>
              <select
                id="restaurant-price"
                value={filters.priceBand}
                onChange={(event) =>
                  setFilter(
                    "priceBand",
                    event.target.value as RestaurantFilters["priceBand"],
                  )
                }
                className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
              >
                <option value="">Any</option>
                <option value="1">₹</option>
                <option value="2">₹₹</option>
                <option value="3">₹₹₹</option>
                <option value="4">₹₹₹₹</option>
              </select>
            </div>
            <div>
              <label htmlFor="restaurant-budget" className="text-xs font-bold text-stone-600">
                Maximum dish budget
              </label>
              <input
                id="restaurant-budget"
                inputMode="numeric"
                value={filters.maxBudget}
                onChange={(event) => setFilter("maxBudget", event.target.value)}
                className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
              />
            </div>
            <div>
              <label htmlFor="restaurant-eta" className="text-xs font-bold text-stone-600">
                Maximum ETA
              </label>
              <input
                id="restaurant-eta"
                inputMode="numeric"
                value={filters.maxEtaMinutes}
                onChange={(event) => setFilter("maxEtaMinutes", event.target.value)}
                placeholder="Minutes"
                className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={resetFilters}
              className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-bold text-stone-700 hover:bg-stone-50"
            >
              Reset filters
            </button>
          </div>
        </section>

        {loading ? (
          <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Loading restaurants">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="h-72 animate-pulse rounded-[1.75rem] bg-stone-200" />
            ))}
          </div>
        ) : error ? (
          <div role="alert" className="mt-6 rounded-3xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
            {error}
          </div>
        ) : result && result.restaurants.length === 0 ? (
          <div className="mt-6 rounded-[2rem] border border-dashed border-stone-300 bg-white px-6 py-16 text-center">
            <p className="font-black text-[#17211b]">No restaurants match these filters.</p>
            <p className="mt-2 text-sm text-stone-500">Try clearing a filter or widening the search.</p>
            <button
              type="button"
              onClick={resetFilters}
              className="mt-5 min-h-11 rounded-2xl bg-emerald-700 px-5 text-sm font-bold text-white"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <>
            <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {result?.restaurants.map((restaurant) => (
                <RestaurantCard key={restaurant.id} restaurant={restaurant} />
              ))}
            </div>
            {result && result.total > result.limit && (
              <div className="mt-6 flex items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={filters.page <= 1}
                  onClick={() => setFilter("page", filters.page - 1)}
                  className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-bold text-stone-700 disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="text-sm font-bold text-stone-500">
                  Page {filters.page} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={filters.page >= totalPages}
                  onClick={() => setFilter("page", filters.page + 1)}
                  className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-bold text-stone-700 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
