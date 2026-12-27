"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AppShell } from "../../../../components/app/AppShell";
import { DishCard } from "../../../../components/menu/DishCard";
import { CartSuccessNotification } from "../../../../components/success/CartSuccessNotification";
import {
  addToCart,
  fetchCart,
  fetchMenu,
  fetchRestaurant,
  type CartView,
  type MenuDish,
  type MenuResponse,
  type RestaurantDetails,
} from "../../../../lib/client/commerce";
import { useSession } from "../../../../components/auth/SessionProvider";

export default function RestaurantMenuPage() {
  const params = useParams<{ restaurantId: string }>();
  const restaurantId = params.restaurantId;
  const { profile } = useSession();
  const [menu, setMenu] = useState<MenuResponse | null>(null);
  const [restaurant, setRestaurant] =
    useState<RestaurantDetails | null>(null);
  const [cart, setCart] = useState<CartView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cartSuccess, setCartSuccess] = useState<{
    dishName: string;
    itemCount: number;
  } | null>(null);
  const [jainFriendly, setJainFriendly] = useState("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxSpiceLevel, setMaxSpiceLevel] = useState("");
  const [diet, setDiet] = useState<"" | "veg" | "jain" | "eggetarian" | "nonveg">("");
  const [allergenText, setAllergenText] = useState("");
  const [page, setPage] = useState(1);

  const menuFilters = useMemo(
    () => ({
      diet,
      allergens: Array.from(
        new Set(
          allergenText
            .split(",")
            .map((value) => value.trim().toLowerCase().replace(/\s+/g, "_"))
            .filter((value) => /^[a-z][a-z0-9_-]*$/.test(value)),
        ),
      ),
      minPrice,
      maxPrice,
      maxSpiceLevel,
      jainFriendly: jainFriendly as "" | "true" | "false",
      page,
      limit: 50,
    }),
    [allergenText, diet, jainFriendly, maxPrice, maxSpiceLevel, minPrice, page],
  );

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetchMenu(
        restaurantId,
        menuFilters,
        profile
          ? { diet: profile.diet, allergens: profile.allergens }
          : null,
      ),
      fetchCart(),
      fetchRestaurant(restaurantId),
    ]).then(([menuResult, cartResult, restaurantResult]) => {
      if (!active) return;
      if (menuResult.ok) {
        setMenu(menuResult.data);
      } else {
        setError(menuResult.error);
        setMenu(null);
      }
      if (cartResult.ok) setCart(cartResult.cart);
      if (restaurantResult.ok) {
        setRestaurant(restaurantResult.restaurant);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [menuFilters, profile, restaurantId]);

  async function handleAdd(dish: MenuDish) {
    setCartSuccess(null);
    setError("");
    const result = await addToCart(restaurantId, dish.id, 1);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError("");
    setCart(result.cart);
    setCartSuccess({
      dishName: dish.name,
      itemCount: result.cart.items.reduce(
        (total, item) => total + item.quantity,
        0,
      ),
    });
  }

  function resetFilters() {
    setLoading(true);
    setError("");
    setDiet(profile?.diet ?? "");
    setAllergenText(profile?.allergens.join(", ") ?? "");
    setMinPrice("");
    setMaxPrice("");
    setMaxSpiceLevel("");
    setJainFriendly("");
    setPage(1);
  }

  const totalPages =
    menu && menu.limit > 0
      ? Math.max(1, Math.ceil(menu.total / menu.limit))
      : 1;

  return (
    <AppShell title="Restaurant menu">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <Link
          href="/restaurants"
          className="inline-flex min-h-11 items-center rounded-full border border-stone-300 bg-white px-4 text-sm font-bold text-stone-700"
        >
          Back to restaurants
        </Link>

        <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-700">
              Menu
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-[#17211b]">
              {menu?.restaurant.name ?? "Restaurant"}
            </h1>
            {menu && (
              <p className="mt-2 text-sm text-stone-500">
                {menu.restaurant.cuisine} · {menu.restaurant.city}
              </p>
            )}
          </div>
          <div className="inline-flex min-h-11 items-center rounded-2xl border border-emerald-200 bg-emerald-50 px-4 text-sm font-bold text-emerald-800">
            <span
              key={cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0}
              className="inline-block cart-count-pulse"
            >
              Cart: {cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0}
            </span>
            {" · "}₹{cart?.total ?? 0}
          </div>
        </div>

        {cartSuccess && (
          <div className="mt-5">
            <CartSuccessNotification
              dishName={cartSuccess.dishName}
              itemCount={cartSuccess.itemCount}
              onDismiss={() => setCartSuccess(null)}
            />
          </div>
        )}

        <section className="mt-6 rounded-[1.75rem] border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-6">
            <div>
              <label htmlFor="menu-diet" className="text-xs font-bold text-stone-600">
                Diet
              </label>
              <select
                id="menu-diet"
                value={diet}
                onChange={(event) => {
                  setDiet(event.target.value as typeof diet);
                  setPage(1);
                }}
                className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm"
              >
                <option value="">Saved preference</option>
                <option value="veg">Vegetarian</option>
                <option value="jain">Jain</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-vegetarian</option>
              </select>
            </div>
            <div>
              <label htmlFor="menu-allergens" className="text-xs font-bold text-stone-600">
                Exclude allergens
              </label>
              <input
                id="menu-allergens"
                value={allergenText}
                onChange={(event) => {
                  setAllergenText(event.target.value);
                  setPage(1);
                }}
                placeholder="peanut, dairy"
                className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="menu-min-price" className="text-xs font-bold text-stone-600">
                Minimum price
              </label>
              <input
                id="menu-min-price"
                inputMode="numeric"
                value={minPrice}
                onChange={(event) => {
                  setMinPrice(event.target.value);
                  setPage(1);
                }}
                className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="menu-max-price" className="text-xs font-bold text-stone-600">
                Maximum price
              </label>
              <input
                id="menu-max-price"
                inputMode="numeric"
                value={maxPrice}
                onChange={(event) => {
                  setMaxPrice(event.target.value);
                  setPage(1);
                }}
                className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="menu-spice" className="text-xs font-bold text-stone-600">
                Maximum spice
              </label>
              <input
                id="menu-spice"
                inputMode="numeric"
                value={maxSpiceLevel}
                onChange={(event) => {
                  setMaxSpiceLevel(event.target.value);
                  setPage(1);
                }}
                className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="menu-jain" className="text-xs font-bold text-stone-600">
                Jain friendly
              </label>
              <select
                id="menu-jain"
                value={jainFriendly}
                onChange={(event) => {
                  setJainFriendly(event.target.value);
                  setPage(1);
                }}
                className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm"
              >
                <option value="">Any</option>
                <option value="true">Yes</option>
                <option value="false">No</option>
              </select>
            </div>
          </div>
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={resetFilters}
              className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-bold text-stone-700"
            >
              Reset filters
            </button>
          </div>
        </section>

        {loading ? (
          <div className="mt-6 grid gap-4 md:grid-cols-2" aria-label="Loading menu">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="h-52 animate-pulse rounded-[1.5rem] bg-stone-200" />
            ))}
          </div>
        ) : error ? (
          <div role="alert" className="mt-6 rounded-3xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
            {error}
          </div>
        ) : menu && menu.dishes.length === 0 ? (
          <div className="mt-6 rounded-[2rem] border border-dashed border-stone-300 bg-white px-6 py-16 text-center">
            <p className="font-black text-[#17211b]">No dishes match these filters.</p>
            <p className="mt-2 text-sm text-stone-500">
              Try widening the dietary or price filters.
            </p>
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
            <div className="mt-6 grid gap-4 md:grid-cols-2">
              {menu?.dishes.map((dish) => (
                <DishCard
                  key={dish.id}
                  dish={dish}
                  restaurantOpen={restaurant?.openNow === true}
                  onAdd={handleAdd}
                />
              ))}
            </div>
            {menu && menu.total > menu.limit && (
              <div className="mt-6 flex items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((value) => value - 1)}
                  className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-bold text-stone-700 disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="text-sm font-bold text-stone-500">
                  Page {page} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((value) => value + 1)}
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
