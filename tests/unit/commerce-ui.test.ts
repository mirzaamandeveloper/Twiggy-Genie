import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  addToCart,
  clearCart,
  fetchCart,
  fetchMenu,
  fetchRestaurant,
  fetchRestaurants,
  menuSearchParams,
  previewOrder,
  restaurantSearchParams,
  removeCartItem,
  type RestaurantFilters,
  updateCartItem,
} from "../../lib/client/commerce";
import { RestaurantCard } from "../../components/restaurants/RestaurantCard";
import { RestaurantResultCard } from "../../components/chat/RestaurantResultCard";

const restaurantFilters: RestaurantFilters = {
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

describe("restaurant discovery API mapping", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps supported restaurant filters and saved profile defaults", () => {
    const params = restaurantSearchParams(
      {
        ...restaurantFilters,
        city: " Bengaluru ",
        cuisine: " South Indian ",
        open: "true",
        minRating: "4.2",
        priceBand: "2",
        diet: "jain",
        allergens: ["peanut"],
        maxBudget: "750",
        maxEtaMinutes: "45",
        page: 2,
      },
      {
        city: "Hyderabad",
        diet: "veg",
        allergens: ["dairy"],
        defaultBudget: 500,
        latitude: 12.9716,
        longitude: 77.5946,
      },
    );

    expect(params.get("city")).toBe("Bengaluru");
    expect(params.get("cuisine")).toBe("South Indian");
    expect(params.get("open")).toBe("true");
    expect(params.get("minRating")).toBe("4.2");
    expect(params.get("priceBand")).toBe("2");
    expect(params.get("diet")).toBe("jain");
    expect(params.getAll("allergens")).toEqual(["peanut"]);
    expect(params.get("maxBudget")).toBe("750");
    expect(params.get("maxEtaMinutes")).toBe("45");
    expect(params.get("latitude")).toBe("12.9716");
    expect(params.get("longitude")).toBe("77.5946");
    expect(params.get("page")).toBe("2");
  });

  it("uses saved diet, allergens and budget when filters are unset", () => {
    const params = restaurantSearchParams(restaurantFilters, {
      city: "Hyderabad",
      diet: "veg",
      allergens: ["dairy", "peanut"],
      defaultBudget: 600,
      latitude: null,
      longitude: null,
    });
    expect(params.get("diet")).toBe("veg");
    expect(params.getAll("allergens")).toEqual(["dairy", "peanut"]);
    expect(params.get("maxBudget")).toBe("600");
  });

  it("does not set open unless it is explicitly requested", () => {
    const omitted = restaurantSearchParams(
      { ...restaurantFilters, open: "" },
      null,
    );
    expect(omitted.has("open")).toBe(false);

    const explicitlyOpen = restaurantSearchParams(
      { ...restaurantFilters, open: "true" },
      null,
    );
    expect(explicitlyOpen.get("open")).toBe("true");
  });

  it("handles restaurant loading success and empty results", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            restaurants: [],
            total: 0,
            page: 1,
            limit: 12,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    await expect(fetchRestaurants(restaurantFilters, null)).resolves.toEqual({
      ok: true,
      data: { restaurants: [], total: 0, page: 1, limit: 12 },
    });
  });

  it("returns safe restaurant API errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { code: "INVALID_QUERY", message: "Invalid search." },
          }),
          { status: 400, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    await expect(fetchRestaurants(restaurantFilters, null)).resolves.toEqual({
      ok: false,
      error: "Invalid search.",
    });
  });
});

describe("menu and cart UI mapping", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps menu filters and saved profile restrictions", () => {
    const params = menuSearchParams(
      {
        diet: "",
        allergens: [],
        minPrice: "100",
        maxPrice: "500",
        maxSpiceLevel: "3",
        jainFriendly: "true",
        page: 2,
        limit: 50,
      },
      { diet: "jain", allergens: ["peanut"] },
    );
    expect(params.get("diet")).toBe("jain");
    expect(params.getAll("allergens")).toEqual(["peanut"]);
    expect(params.get("minPrice")).toBe("100");
    expect(params.get("maxPrice")).toBe("500");
    expect(params.get("maxSpiceLevel")).toBe("3");
    expect(params.get("jainFriendly")).toBe("true");
    expect(params.get("page")).toBe("2");
  });

  it("handles menu response data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            restaurant: {
              id: "R001",
              name: "Test Restaurant",
              city: "Bengaluru",
              cuisine: "South Indian",
            },
            dishes: [],
            total: 0,
            page: 1,
            limit: 50,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    await expect(
      fetchMenu(
        "R001",
        {
          diet: "veg",
          allergens: [],
          minPrice: "",
          maxPrice: "",
          maxSpiceLevel: "",
          jainFriendly: "",
          page: 1,
          limit: 50,
        },
        null,
      ),
    ).resolves.toMatchObject({
      ok: true,
      data: { restaurant: { id: "R001" }, dishes: [] },
    });
  });

  it("maps add-to-cart request and refreshes server cart data", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            cart: {
              id: "cart-1",
              restaurant: { id: "R001", name: "Test Restaurant" },
              items: [
                {
                  id: "item-1",
                  dishId: "D0001",
                  name: "Test Dish",
                  quantity: 1,
                  unitPrice: 250,
                  addedAtPrice: 250,
                  lineTotal: 250,
                },
              ],
              subtotal: 250,
              total: 250,
            },
          }),
          { status: 201, headers: { "content-type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(addToCart("R001", "D0001", 1)).resolves.toMatchObject({
      ok: true,
      cart: { total: 250, items: [{ dishId: "D0001", quantity: 1 }] },
    });
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect(request.method).toBe("POST");
    expect(JSON.parse(request.body as string)).toEqual({
      restaurantId: "R001",
      dishId: "D0001",
      quantity: 1,
    });
  });

  it("handles failed add-to-cart and cart loading safely", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({
              error: {
                code: "CART_RESTAURANT_CONFLICT",
                message: "Clear the current cart first.",
              },
            }),
            { status: 409, headers: { "content-type": "application/json" } },
          ),
        ),
    );
    await expect(addToCart("R002", "D0002", 1)).resolves.toEqual({
      ok: false,
      error: "Clear the current cart first.",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ cart: null }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    await expect(fetchCart()).resolves.toEqual({ ok: true, cart: null });
  });

  it("handles closed restaurant and restaurant-detail responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({
              error: {
                code: "RESTAURANT_CLOSED",
                message: "The restaurant is closed.",
              },
            }),
            { status: 409, headers: { "content-type": "application/json" } },
          ),
        ),
    );
    await expect(addToCart("R001", "D0001", 1)).resolves.toEqual({
      ok: false,
      error: "The restaurant is closed.",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            restaurant: {
              id: "R001",
              name: "Test Restaurant",
              city: "Bengaluru",
              cuisine: "South Indian",
              rating: 4.5,
              priceBand: 2,
              openHours: "09:00-23:00",
              openNow: true,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    await expect(fetchRestaurant("R001")).resolves.toMatchObject({
      ok: true,
      restaurant: { id: "R001", openNow: true },
    });
  });

  it.each([
    { openNow: true, label: "Open", colorClass: "bg-emerald-100 text-emerald-800" },
    { openNow: false, label: "Closed", colorClass: "bg-rose-100 text-rose-800" },
    { openNow: null, label: "Status unavailable", colorClass: "bg-stone-100 text-stone-600" },
  ])(
    "shows $label consistently on main and chat restaurant cards",
    ({ openNow, label, colorClass }) => {
      const mainMarkup = renderToStaticMarkup(
        createElement(RestaurantCard, {
          restaurant: {
            id: "R070",
            name: "Biryani Hub 70",
            city: "Hyderabad",
            cuisine: "Healthy",
            rating: 4.7,
            priceBand: 2,
            openNow,
            openHours: "18:00-02:00",
            lowestMatchingDishPrice: 180,
            estimatedDelivery: {
              available: false,
              approximate: true,
              minutes: null,
              distanceKm: null,
            },
          },
        }),
      );
      const chatMarkup = renderToStaticMarkup(
        createElement(RestaurantResultCard, {
          restaurant: {
            id: "R070",
            name: "Biryani Hub 70",
            openNow,
          },
        }),
      );
      const badgeMarkup = `${colorClass}">${label}</span>`;

      expect(mainMarkup).toContain(badgeMarkup);
      expect(chatMarkup).toContain(badgeMarkup);
      if (openNow === false) {
        expect(mainMarkup).toContain('href="/restaurants/R070"');
        expect(chatMarkup).toContain('href="/restaurants/R070"');
      }
    },
  );

  it("maps quantity updates and item removal requests", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          cart: {
            id: "cart-1",
            restaurant: { id: "R001", name: "Test Restaurant" },
            items: [
              {
                id: "item-1",
                dishId: "D0001",
                name: "Test Dish",
                quantity: 2,
                unitPrice: 250,
                addedAtPrice: 250,
                lineTotal: 500,
              },
            ],
            subtotal: 500,
            total: 500,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(updateCartItem("item-1", 2)).resolves.toMatchObject({
      ok: true,
      cart: { total: 500 },
    });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/cart/items/item-1");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "PATCH" });
    expect(
      JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string),
    ).toEqual({ quantity: 2 });

    await removeCartItem("item-1");
    expect(fetchMock.mock.calls[1][0]).toBe("/api/cart/items/item-1");
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: "DELETE" });
  });

  it("maps cart clearing and refreshes server cart state", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ cart: null }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        ),
    );
    await expect(clearCart()).resolves.toEqual({ ok: true, cart: null });
  });

  it("maps preview response totals without a place-order call", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          preview: {
            restaurant: { id: "R001", name: "Test Restaurant" },
            items: [
              {
                dishId: "D0001",
                name: "Test Dish",
                quantity: 2,
                unitPrice: 250,
                lineTotal: 500,
              },
            ],
            subtotal: 500,
            charges: [],
            total: 500,
            estimatedDelivery: {
              available: true,
              approximate: true,
              minutes: 35,
              distanceKm: 4,
            },
            confirmationId: "server-generated-confirmation",
            expiresAt: "2026-12-27T08:00:00.000Z",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(previewOrder()).resolves.toMatchObject({
      ok: true,
      preview: {
        subtotal: 500,
        total: 500,
        restaurant: { name: "Test Restaurant" },
        estimatedDelivery: { minutes: 35 },
      },
    });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/orders/preview");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST" });
  });

  it("handles preview failures and changed-cart errors safely", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: "STALE_CONFIRMATION",
              message: "The cart changed. Preview the order again.",
            },
          }),
          { status: 409, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    await expect(previewOrder()).resolves.toEqual({
      ok: false,
      error: "The cart changed. Preview the order again.",
    });
  });
});
