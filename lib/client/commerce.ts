import { readApiError } from "./http";

export interface RestaurantSearchResult {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  priceBand: number;
  openNow: boolean | null;
  openHours: string;
  lowestMatchingDishPrice: number;
  estimatedDelivery: {
    available: boolean;
    approximate: boolean;
    minutes: number | null;
    distanceKm: number | null;
  };
}

export interface RestaurantSearchResponse {
  restaurants: RestaurantSearchResult[];
  total: number;
  page: number;
  limit: number;
}

export interface MenuDish {
  id: string;
  name: string;
  price: number;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  prepMinutes: number;
  rating: number;
}

export interface MenuResponse {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  };
  dishes: MenuDish[];
  total: number;
  page: number;
  limit: number;
}

export interface CartView {
  id: string;
  restaurant: { id: string; name: string } | null;
  items: Array<{
    id: string;
    dishId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    addedAtPrice: number;
    lineTotal: number;
  }>;
  subtotal: number;
  total: number;
}

export interface OrderPreviewView {
  restaurant: { id: string; name: string };
  items: Array<{
    dishId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  subtotal: number;
  charges: Array<{ label: string; amount: number }>;
  total: number;
  estimatedDelivery: {
    available: boolean;
    approximate: boolean;
    minutes: number | null;
    distanceKm: number | null;
  };
  confirmationId: string;
  expiresAt: string;
}

export async function updateCartItem(
  itemId: string,
  quantity: number,
): Promise<
  | { ok: true; cart: CartView }
  | { ok: false; error: string }
> {
  try {
    const response = await fetch(
      `/api/cart/items/${encodeURIComponent(itemId)}`,
      {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ quantity }),
      },
    );
    if (!response.ok) {
      return { ok: false, error: await readApiError(response) };
    }
    const payload = (await response.json()) as { cart: CartView };
    return { ok: true, cart: payload.cart };
  } catch {
    return {
      ok: false,
      error: "The network request failed. Please check your connection.",
    };
  }
}

export async function removeCartItem(
  itemId: string,
): Promise<
  | { ok: true; cart: CartView }
  | { ok: false; error: string }
> {
  try {
    const response = await fetch(
      `/api/cart/items/${encodeURIComponent(itemId)}`,
      {
        method: "DELETE",
        credentials: "same-origin",
      },
    );
    if (!response.ok) {
      return { ok: false, error: await readApiError(response) };
    }
    const payload = (await response.json()) as { cart: CartView };
    return { ok: true, cart: payload.cart };
  } catch {
    return {
      ok: false,
      error: "The network request failed. Please check your connection.",
    };
  }
}

export async function clearCart(): Promise<
  | { ok: true; cart: CartView | null }
  | { ok: false; error: string }
> {
  try {
    const response = await fetch("/api/cart", {
      method: "DELETE",
      credentials: "same-origin",
    });
    if (!response.ok) {
      return { ok: false, error: await readApiError(response) };
    }
    const payload = (await response.json()) as { cart: CartView | null };
    return { ok: true, cart: payload.cart };
  } catch {
    return {
      ok: false,
      error: "The network request failed. Please check your connection.",
    };
  }
}

export async function previewOrder(): Promise<
  | { ok: true; preview: OrderPreviewView }
  | { ok: false; error: string }
> {
  try {
    const response = await fetch("/api/orders/preview", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    if (!response.ok) {
      return { ok: false, error: await readApiError(response) };
    }
    const payload = (await response.json()) as {
      preview: OrderPreviewView;
    };
    return { ok: true, preview: payload.preview };
  } catch {
    return {
      ok: false,
      error: "The network request failed. Please check your connection.",
    };
  }
}

export interface RestaurantDetails {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  priceBand: number;
  openHours: string;
  openNow: boolean;
}

export async function fetchRestaurant(
  restaurantId: string,
): Promise<
  | { ok: true; restaurant: RestaurantDetails }
  | { ok: false; error: string }
> {
  try {
    const response = await fetch(
      `/api/restaurants/${encodeURIComponent(restaurantId)}`,
      { credentials: "same-origin", cache: "no-store" },
    );
    if (!response.ok) {
      return { ok: false, error: await readApiError(response) };
    }
    const payload = (await response.json()) as {
      restaurant: RestaurantDetails;
    };
    return { ok: true, restaurant: payload.restaurant };
  } catch {
    return {
      ok: false,
      error: "The network request failed. Please check your connection.",
    };
  }
}

export type RestaurantFilters = {
  city: string;
  cuisine: string;
  open: "" | "true" | "false";
  minRating: string;
  priceBand: "" | "1" | "2" | "3" | "4";
  diet: "" | "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  maxBudget: string;
  maxEtaMinutes: string;
  page: number;
  limit: number;
};

export function restaurantSearchParams(
  filters: RestaurantFilters,
  profile: {
    city?: string | null;
    diet?: "veg" | "jain" | "eggetarian" | "nonveg";
    allergens?: string[];
    defaultBudget?: number;
    latitude?: number | null;
    longitude?: number | null;
  } | null,
): URLSearchParams {
  const params = new URLSearchParams();
  const city = filters.city.trim() || profile?.city?.trim() || "";
  if (city) params.set("city", city);
  if (filters.cuisine.trim()) params.set("cuisine", filters.cuisine.trim());
  if (filters.open) params.set("open", filters.open);
  if (filters.minRating) params.set("minRating", filters.minRating);
  if (filters.priceBand) params.set("priceBand", filters.priceBand);

  const diet = filters.diet || profile?.diet;
  if (diet) params.set("diet", diet);

  const allergens =
    filters.allergens.length > 0
      ? filters.allergens
      : profile?.allergens ?? [];
  for (const allergen of allergens) params.append("allergens", allergen);

  const maxBudget =
    filters.maxBudget.trim() ||
    (profile?.defaultBudget !== undefined
      ? profile.defaultBudget.toString()
      : "");
  if (maxBudget) params.set("maxBudget", maxBudget);

  if (filters.maxEtaMinutes.trim()) {
    params.set("maxEtaMinutes", filters.maxEtaMinutes.trim());
  }
  if (
    profile?.latitude !== null &&
    profile?.latitude !== undefined &&
    profile?.longitude !== null &&
    profile?.longitude !== undefined
  ) {
    params.set("latitude", profile.latitude.toString());
    params.set("longitude", profile.longitude.toString());
  }
  params.set("page", filters.page.toString());
  params.set("limit", filters.limit.toString());
  return params;
}

export async function fetchRestaurants(
  filters: RestaurantFilters,
  profile: {
    city?: string | null;
    diet?: "veg" | "jain" | "eggetarian" | "nonveg";
    allergens?: string[];
    defaultBudget?: number;
    latitude?: number | null;
    longitude?: number | null;
  } | null,
): Promise<
  | { ok: true; data: RestaurantSearchResponse }
  | { ok: false; error: string }
> {
  try {
    const response = await fetch(
      `/api/restaurants?${restaurantSearchParams(filters, profile).toString()}`,
      { credentials: "same-origin", cache: "no-store" },
    );
    if (!response.ok) {
      return { ok: false, error: await readApiError(response) };
    }
    return {
      ok: true,
      data: (await response.json()) as RestaurantSearchResponse,
    };
  } catch {
    return {
      ok: false,
      error: "The network request failed. Please check your connection.",
    };
  }
}

export function menuSearchParams(filters: {
  diet: "" | "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  minPrice: string;
  maxPrice: string;
  maxSpiceLevel: string;
  jainFriendly: "" | "true" | "false";
  page: number;
  limit: number;
}, profile: {
  diet?: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens?: string[];
} | null): URLSearchParams {
  const params = new URLSearchParams();
  const diet = filters.diet || profile?.diet;
  if (diet) params.set("diet", diet);
  const allergens =
    filters.allergens.length > 0
      ? filters.allergens
      : profile?.allergens ?? [];
  for (const allergen of allergens) params.append("allergens", allergen);
  if (filters.minPrice) params.set("minPrice", filters.minPrice);
  if (filters.maxPrice) params.set("maxPrice", filters.maxPrice);
  if (filters.maxSpiceLevel) params.set("maxSpiceLevel", filters.maxSpiceLevel);
  if (filters.jainFriendly) params.set("jainFriendly", filters.jainFriendly);
  params.set("page", filters.page.toString());
  params.set("limit", filters.limit.toString());
  return params;
}

export async function fetchMenu(
  restaurantId: string,
  filters: {
    diet: "" | "veg" | "jain" | "eggetarian" | "nonveg";
    allergens: string[];
    minPrice: string;
    maxPrice: string;
    maxSpiceLevel: string;
    jainFriendly: "" | "true" | "false";
    page: number;
    limit: number;
  },
  profile: {
    diet?: "veg" | "jain" | "eggetarian" | "nonveg";
    allergens?: string[];
  } | null,
): Promise<{ ok: true; data: MenuResponse } | { ok: false; error: string }> {
  try {
    const params = menuSearchParams(filters, profile);
    const response = await fetch(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu?${params.toString()}`,
      { credentials: "same-origin", cache: "no-store" },
    );
    if (!response.ok) {
      return { ok: false, error: await readApiError(response) };
    }
    return { ok: true, data: (await response.json()) as MenuResponse };
  } catch {
    return {
      ok: false,
      error: "The network request failed. Please check your connection.",
    };
  }
}

export async function fetchCart(): Promise<
  | { ok: true; cart: CartView | null }
  | { ok: false; error: string }
> {
  try {
    const response = await fetch("/api/cart", {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!response.ok) {
      return { ok: false, error: await readApiError(response) };
    }
    const payload = (await response.json()) as { cart: CartView | null };
    return { ok: true, cart: payload.cart };
  } catch {
    return {
      ok: false,
      error: "The network request failed. Please check your connection.",
    };
  }
}

export async function addToCart(
  restaurantId: string,
  dishId: string,
  quantity = 1,
): Promise<
  | { ok: true; cart: CartView }
  | { ok: false; error: string }
> {
  try {
    const response = await fetch("/api/cart/items", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ restaurantId, dishId, quantity }),
    });
    if (!response.ok) {
      return { ok: false, error: await readApiError(response) };
    }
    const payload = (await response.json()) as { cart: CartView };
    return { ok: true, cart: payload.cart };
  } catch {
    return {
      ok: false,
      error: "The network request failed. Please check your connection.",
    };
  }
}
