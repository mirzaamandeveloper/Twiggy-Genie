import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { getDb, getPool, closeDatabasePool } from "../../db/client";
import {
  carts,
  dishes,
  orderConfirmations,
  orders,
  restaurants,
  userDietaryPreferences,
  userProfiles,
  userSessions,
  users,
} from "../../db/schema";
import { SESSION_COOKIE_NAME, createSessionRecord } from "../../lib/server/sessions";
import { hashOpaqueToken } from "../../lib/server/security";
import { POST as addItem } from "../../app/api/cart/items/route";
import {
  DELETE as clearCartRoute,
  GET as getCart,
} from "../../app/api/cart/route";
import {
  DELETE as removeItem,
  PATCH as updateItem,
} from "../../app/api/cart/items/[id]/route";
import { GET as restaurantSearch } from "../../app/api/restaurants/route";
import { GET as restaurantMenu } from "../../app/api/restaurants/[id]/menu/route";
import { POST as orderPreview } from "../../app/api/orders/preview/route";
import { POST as approveOrder } from "../../app/api/orders/approve/route";
import { POST as approveHighValueOrder } from "../../app/api/orders/approve-high-value/route";
import { POST as approveChatOrder } from "../../app/api/chat/approve-order/route";
import { createChatOrderApprovalHandle } from "../../lib/server/chat-order-approval";
import {
  GET as orderList,
  POST as placeOrderRoute,
} from "../../app/api/orders/route";
import { GET as orderDetails } from "../../app/api/orders/[id]/route";
import { POST as cancelOrderRoute } from "../../app/api/orders/[id]/cancel/route";
import {
  advanceOrderStatuses,
  approveHighValueOrderConfirmation,
} from "../../services/commerce/orders";

const originalNodeEnv = process.env.NODE_ENV;
if (originalNodeEnv === "test") Reflect.deleteProperty(process.env, "NODE_ENV");
loadEnvConfig(process.cwd(), true);
Reflect.set(process.env, "NODE_ENV", "test");
const originalAuthSecret = process.env.AUTH_SECRET;
Reflect.set(
  process.env,
  "AUTH_SECRET",
  "commerce-integration-test-secret-with-at-least-thirty-two-bytes",
);

const originalAppUrl = process.env.APP_URL;
Reflect.set(process.env, "APP_URL", "http://localhost:3000");
const database = getDb("test");
const createdUserIds: string[] = [];
const userCookies = new Map<string, string>();
let originalRestaurant: { openHours: string; isOpen: boolean } | undefined;
let originalDishPrice: number | undefined;
let originalDishName: string | undefined;

function jsonRequest(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    origin?: string | null;
  } = {},
): Request {
  const headers = new Headers();
  if (options.origin !== null) {
    headers.set("origin", options.origin ?? "http://localhost:3000");
  }
  if (options.body !== undefined) headers.set("content-type", "application/json");
  if (options.cookie) headers.set("cookie", options.cookie);
  return new Request(`http://localhost:3000${path}`, {
    method: options.method ?? (options.body === undefined ? "GET" : "POST"),
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
}

function formatTime(minutes: number): string {
  const normalized = ((minutes % 1_440) + 1_440) % 1_440;
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(
    normalized % 60,
  ).padStart(2, "0")}`;
}

function currentIndiaMinute(): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  return (
    Number(parts.find((part) => part.type === "hour")?.value) * 60 +
    Number(parts.find((part) => part.type === "minute")?.value)
  );
}

async function createTestUser(name: string): Promise<string> {
  const email = `commerce-${randomUUID()}@example.test`;
  const [user] = await database
    .insert(users)
    .values({ email, passwordHash: null })
    .returning({ id: users.id });
  createdUserIds.push(user.id);
  await database.insert(userProfiles).values({
    userId: user.id,
    fullName: name,
    city: "Bengaluru",
    address: "Integration Test Address",
    latitude: 13.05,
    longitude: 77.61,
    defaultBudget: 1_000,
  });
  await database.insert(userDietaryPreferences).values({
    userId: user.id,
    diet: "veg",
  });
  const session = createSessionRecord(user.id);
  await database.insert(userSessions).values(session.record);
  userCookies.set(
    user.id,
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(session.token)}`,
  );
  return user.id;
}

async function responseJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

async function addDish(userId: string, dishId = "D0001"): Promise<Response> {
  return addItem(
    jsonRequest("/api/cart/items", {
      cookie: userCookies.get(userId),
      body: { dishId, quantity: 1 },
    }),
  );
}

async function createPreview(userId: string): Promise<{
  response: Response;
  confirmationId: string;
  total: number;
  expiresAt: string;
}> {
  const response = await orderPreview(
    jsonRequest("/api/orders/preview", {
      method: "POST",
      cookie: userCookies.get(userId),
    }),
  );
  if (!response.ok) {
    throw new Error(`Order preview failed with status ${response.status}`);
  }
  const body = await responseJson<{
    preview: { confirmationId: string; total: number; expiresAt: string };
  }>(response);
  return {
    response,
    confirmationId: body.preview.confirmationId,
    total: body.preview.total,
    expiresAt: body.preview.expiresAt,
  };
}

async function placeWith(userId: string, confirmationId: string): Promise<Response> {
  return placeOrderRoute(
    jsonRequest("/api/orders", {
      method: "POST",
      cookie: userCookies.get(userId),
      body: { confirmationId },
    }),
  );
}

async function approveWith(
  userId: string,
  confirmationId: string,
): Promise<Response> {
  return approveOrder(
    jsonRequest("/api/orders/approve", {
      method: "POST",
      cookie: userCookies.get(userId),
      body: { confirmationId },
    }),
  );
}

describe("P2 commerce test-database integration", () => {
  let firstUserId: string;
  let secondUserId: string;

  beforeAll(async () => {
    expect(process.env.TEST_DATABASE_URL).toBeTruthy();
    expect(process.env.NODE_ENV).toBe("test");
    const health = await getPool("test").query("SELECT 1 AS ok");
    expect(health.rows[0]?.ok).toBe(1);

    const [restaurant] = await database
      .select({ openHours: restaurants.openHours, isOpen: restaurants.isOpen })
      .from(restaurants)
      .where(eq(restaurants.id, "R001"));
    const [dish] = await database
        .select({ name: dishes.name, price: dishes.price })
      .from(dishes)
      .where(eq(dishes.id, "D0001"));
    expect(restaurant).toBeDefined();
    expect(dish).toBeDefined();
    originalRestaurant = restaurant;
    originalDishPrice = dish.price;
    originalDishName = dish.name;

    const minute = currentIndiaMinute();
    await database
      .update(restaurants)
      .set({
        openHours: `${formatTime(minute - 300)}-${formatTime(minute + 300)}`,
        isOpen: true,
      })
      .where(eq(restaurants.id, "R001"));

    firstUserId = await createTestUser("Commerce Test User");
    secondUserId = await createTestUser("Second Commerce User");
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      const ownedOrders = await database
        .select({ id: orders.id })
        .from(orders)
        .where(inArray(orders.userId, createdUserIds));
      if (ownedOrders.length > 0) {
        await database
          .delete(orders)
          .where(inArray(orders.id, ownedOrders.map(({ id }) => id)));
      }
      await database
        .delete(carts)
        .where(inArray(carts.userId, createdUserIds));
      await database.delete(users).where(inArray(users.id, createdUserIds));
    }
    if (originalRestaurant) {
      await database
        .update(restaurants)
        .set(originalRestaurant)
        .where(eq(restaurants.id, "R001"));
    }
    if (originalDishPrice !== undefined) {
      await database
        .update(dishes)
        .set({
          price: originalDishPrice,
          ...(originalDishName !== undefined ? { name: originalDishName } : {}),
        })
        .where(eq(dishes.id, "D0001"));
    }
    await closeDatabasePool("test");
    if (originalAppUrl === undefined) {
      Reflect.deleteProperty(process.env, "APP_URL");
    } else {
      Reflect.set(process.env, "APP_URL", originalAppUrl);
    }
    if (originalNodeEnv === undefined) {
      Reflect.deleteProperty(process.env, "NODE_ENV");
    } else {
      Reflect.set(process.env, "NODE_ENV", originalNodeEnv);
    }
    if (originalAuthSecret === undefined) {
      Reflect.deleteProperty(process.env, "AUTH_SECRET");
    } else {
      Reflect.set(process.env, "AUTH_SECRET", originalAuthSecret);
    }
  });

  it("filters restaurant discovery and menus using seeded records", async () => {
    const search = await restaurantSearch(
      jsonRequest(
        "/api/restaurants?city=Bengaluru&cuisine=South%20Indian&open=true&minRating=4.7&priceBand=2&diet=veg",
      ),
    );
    expect(search.status).toBe(200);
    const searchResult = await responseJson<{
      restaurants: Array<{ id: string; openNow: boolean }>;
    }>(search);
    expect(searchResult.restaurants).toContainEqual(
      expect.objectContaining({ id: "R001", openNow: true }),
    );

    const budgetFilter = await restaurantSearch(
      jsonRequest("/api/restaurants?city=Bengaluru&diet=veg&maxBudget=300"),
    );
    const budgetResult = await responseJson<{
      restaurants: Array<{ id: string; lowestMatchingDishPrice: number }>;
    }>(budgetFilter);
    expect(budgetResult.restaurants).toContainEqual(
      expect.objectContaining({
        id: "R001",
        lowestMatchingDishPrice: expect.any(Number),
      }),
    );
    expect(
      budgetResult.restaurants.find(({ id }) => id === "R001")
        ?.lowestMatchingDishPrice,
    ).toBeLessThanOrEqual(300);

    const etaFilter = await restaurantSearch(
      jsonRequest(
        "/api/restaurants?city=Bengaluru&maxEtaMinutes=30&latitude=13.04221&longitude=77.61355",
      ),
    );
    expect(
      (
        await responseJson<{
          restaurants: Array<{ id: string; estimatedDelivery: { available: boolean } }>;
        }>(etaFilter)
      ).restaurants,
    ).toContainEqual(
      expect.objectContaining({
        id: "R001",
        estimatedDelivery: expect.objectContaining({ available: true }),
      }),
    );

    await database
      .update(restaurants)
      .set({ isOpen: false })
      .where(eq(restaurants.id, "R001"));
    try {
      const closedOnly = await restaurantSearch(
        jsonRequest("/api/restaurants?city=Bengaluru&open=false"),
      );
      expect(
        (
          await responseJson<{
            restaurants: Array<{ id: string; openNow: boolean }>;
          }>(closedOnly)
        ).restaurants,
      ).toContainEqual(expect.objectContaining({ id: "R001", openNow: false }));
    } finally {
      await database
        .update(restaurants)
        .set({ isOpen: true })
        .where(eq(restaurants.id, "R001"));
    }

    const allergenMenu = await restaurantMenu(
      jsonRequest("/api/restaurants/R001/menu?diet=veg&allergens=peanut"),
      { params: Promise.resolve({ id: "R001" }) },
    );
    expect(allergenMenu.status).toBe(200);
    const menu = await responseJson<{
      dishes: Array<{ id: string; vegType: string; allergens: string[] }>;
    }>(allergenMenu);
    expect(menu.dishes.every((dish) => dish.vegType === "veg")).toBe(true);
    expect(
      menu.dishes.every((dish) => !dish.allergens.includes("peanut")),
    ).toBe(true);

    const unknownAllergenMenu = await restaurantMenu(
      jsonRequest("/api/restaurants/R001/menu?allergens=lupin"),
      { params: Promise.resolve({ id: "R001" }) },
    );
    expect(
      (await responseJson<{ total: number }>(unknownAllergenMenu)).total,
    ).toBe(0);
    const unknownRestaurantMenu = await restaurantMenu(
      jsonRequest("/api/restaurants/R999/menu"),
      { params: Promise.resolve({ id: "R999" }) },
    );
    expect(unknownRestaurantMenu.status).toBe(404);

    const invalidFilters = await restaurantSearch(
      jsonRequest("/api/restaurants?maxEtaMinutes=15"),
    );
    expect(invalidFilters.status).toBe(400);
  });

  it("enforces authentication, same-origin, user isolation, diet, and cart rules", async () => {
    const anonymous = await getCart(jsonRequest("/api/cart"));
    expect(anonymous.status).toBe(401);

    const missingOrigin = await addItem(
      jsonRequest("/api/cart/items", {
        origin: null,
        cookie: userCookies.get(firstUserId),
        body: { dishId: "D0001" },
      }),
    );
    expect(missingOrigin.status).toBe(403);

    const firstAdd = await addDish(firstUserId);
    expect(firstAdd.status).toBe(201);
    const cartResponse = await getCart(
      jsonRequest("/api/cart", { cookie: userCookies.get(firstUserId) }),
    );
    const cartBody = await responseJson<{
      cart: { id: string; items: Array<{ id: string; quantity: number }>; subtotal: number };
    }>(cartResponse);
    expect(cartBody.cart.items).toHaveLength(1);
    expect(cartBody.cart.items[0]?.quantity).toBe(1);

    await database
      .update(dishes)
      .set({ price: (originalDishPrice ?? 1) + 10 })
      .where(eq(dishes.id, "D0001"));
    const repricedCart = await getCart(
      jsonRequest("/api/cart", { cookie: userCookies.get(firstUserId) }),
    );
    expect(
      (await responseJson<{ cart: { subtotal: number } }>(repricedCart)).cart.subtotal,
    ).toBe(cartBody.cart.subtotal + 10);
    await database
      .update(dishes)
      .set({ price: originalDishPrice ?? 1 })
      .where(eq(dishes.id, "D0001"));

    const otherCart = await getCart(
      jsonRequest("/api/cart", { cookie: userCookies.get(secondUserId) }),
    );
    expect(await responseJson<{ cart: unknown }>(otherCart)).toMatchObject({ cart: null });

    const forbiddenDish = await addDish(firstUserId, "D0002");
    expect(forbiddenDish.status).toBe(422);
    const otherRestaurant = await addDish(firstUserId, "D0026");
    expect(otherRestaurant.status).toBe(409);

    const itemId = cartBody.cart.items[0]?.id ?? "";
    const crossUserRemoval = await removeItem(
      jsonRequest(`/api/cart/items/${itemId}`, {
        method: "DELETE",
        cookie: userCookies.get(secondUserId),
      }),
      { params: Promise.resolve({ id: itemId }) },
    );
    expect(crossUserRemoval.status).toBe(404);

    const invalidQuantity = await updateItem(
      jsonRequest(`/api/cart/items/${itemId}`, {
        method: "PATCH",
        cookie: userCookies.get(firstUserId),
        body: { quantity: 0 },
      }),
      { params: Promise.resolve({ id: itemId }) },
    );
    expect(invalidQuantity.status).toBe(400);

    const updated = await updateItem(
      jsonRequest(`/api/cart/items/${itemId}`, {
        method: "PATCH",
        cookie: userCookies.get(firstUserId),
        body: { quantity: 2 },
      }),
      { params: Promise.resolve({ id: itemId }) },
    );
    expect(updated.status).toBe(200);
    const updatedBody = await responseJson<{
      cart: { items: Array<{ quantity: number }>; subtotal: number };
    }>(updated);
    expect(updatedBody.cart.items[0]?.quantity).toBe(2);
    expect(updatedBody.cart.subtotal).toBe(cartBody.cart.subtotal * 2);

    const removed = await removeItem(
      jsonRequest(`/api/cart/items/${itemId}`, {
        method: "DELETE",
        cookie: userCookies.get(firstUserId),
      }),
      { params: Promise.resolve({ id: itemId }) },
    );
    expect(removed.status).toBe(200);
    expect(
      (await responseJson<{ cart: { items: unknown[] } }>(removed)).cart.items,
    ).toHaveLength(0);

    expect((await addDish(firstUserId)).status).toBe(201);
    const cleared = await clearCartRoute(
      jsonRequest("/api/cart", {
        method: "DELETE",
        cookie: userCookies.get(firstUserId),
      }),
    );
    expect(cleared.status).toBe(200);
    expect(
      (await responseJson<{ cart: { items: unknown[] } }>(cleared)).cart.items,
    ).toHaveLength(0);
  }, 60_000);

  it("binds previews to current cart, user, price, profile, and single-use placement", async () => {
    expect((await addDish(firstUserId)).status).toBe(201);

    const firstPreview = await createPreview(firstUserId);
    expect(firstPreview.response.status).toBe(200);
    expect(firstPreview.confirmationId).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const [storedConfirmation] = await database
      .select({
        userId: orderConfirmations.userId,
        cartId: orderConfirmations.cartId,
        total: orderConfirmations.total,
        tokenHash: orderConfirmations.tokenHash,
        expiresAt: orderConfirmations.expiresAt,
      })
      .from(orderConfirmations)
      .where(eq(orderConfirmations.tokenHash, hashOpaqueToken(firstPreview.confirmationId)));
    expect(storedConfirmation.tokenHash).not.toBe(firstPreview.confirmationId);
    expect(storedConfirmation.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(storedConfirmation.userId).toBe(firstUserId);
    expect(storedConfirmation.total).toBe(firstPreview.total);
    expect(
      Math.abs(
        storedConfirmation.expiresAt.getTime() - Date.now() - 5 * 60 * 1_000,
      ),
    ).toBeLessThan(5_000);

    expect((await approveWith(secondUserId, firstPreview.confirmationId)).status).toBe(409);
    expect((await approveWith(firstUserId, firstPreview.confirmationId)).status).toBe(204);
    const otherUserPlace = await placeWith(secondUserId, firstPreview.confirmationId);
    expect(otherUserPlace.status).toBe(409);

    const staleMutationPreview = await createPreview(firstUserId);
    expect((await approveWith(firstUserId, staleMutationPreview.confirmationId)).status).toBe(204);
    expect((await addDish(firstUserId, "D0003")).status).toBe(201);
    expect(
      (await placeWith(firstUserId, staleMutationPreview.confirmationId)).status,
    ).toBe(409);
    expect((await clearCartRoute(
      jsonRequest("/api/cart", {
        method: "DELETE",
        cookie: userCookies.get(firstUserId),
      }),
    )).status).toBe(200);

    expect((await addDish(firstUserId)).status).toBe(201);
    const expiredPreview = await createPreview(firstUserId);
    expect((await approveWith(firstUserId, expiredPreview.confirmationId)).status).toBe(204);
    await database
      .update(orderConfirmations)
      .set({ expiresAt: new Date(Date.now() - 1_000) })
      .where(
        eq(
          orderConfirmations.tokenHash,
          hashOpaqueToken(expiredPreview.confirmationId),
        ),
      );
    expect((await placeWith(firstUserId, expiredPreview.confirmationId)).status).toBe(409);

      const profilePreview = await createPreview(firstUserId);
      expect(
        (await approveWith(firstUserId, profilePreview.confirmationId)).status,
      ).toBe(204);
      await database
        .update(userProfiles)
        .set({ address: "Changed Integration Address" })
        .where(eq(userProfiles.userId, firstUserId));
      try {
        expect((await placeWith(firstUserId, profilePreview.confirmationId)).status).toBe(409);
      } finally {
        await database
          .update(userProfiles)
          .set({ address: "Integration Test Address" })
          .where(eq(userProfiles.userId, firstUserId));
      }

    const pricePreview = await createPreview(firstUserId);
    expect(
      (await approveWith(firstUserId, pricePreview.confirmationId)).status,
    ).toBe(204);
    await database
      .update(dishes)
      .set({ price: (originalDishPrice ?? 1) + 1 })
      .where(eq(dishes.id, "D0001"));
    try {
      expect((await placeWith(firstUserId, pricePreview.confirmationId)).status).toBe(409);
    } finally {
      await database
        .update(dishes)
        .set({ price: originalDishPrice ?? 1 })
        .where(eq(dishes.id, "D0001"));
    }

    const validPreview = await createPreview(firstUserId);
    expect(
      (await placeWith(firstUserId, validPreview.confirmationId)).status,
    ).toBe(409);
    expect((await approveWith(firstUserId, validPreview.confirmationId)).status).toBe(204);
    const concurrent = await Promise.all([
      placeWith(firstUserId, validPreview.confirmationId),
      placeWith(firstUserId, validPreview.confirmationId),
    ]);
    expect(concurrent.map((response) => response.status).sort()).toEqual([201, 409]);

    const winner = concurrent.find((response) => response.status === 201);
    if (!winner) throw new Error("Concurrent placement did not create an order");
    const placed = await responseJson<{
      order: { id: string; orderNumber: string; status: string; total: number };
    }>(winner);
    expect(placed.order.status).toBe("PLACED");
    expect(placed.order.total).toBe(validPreview.total);

    const orderRead = await orderDetails(
      jsonRequest(`/api/orders/${placed.order.orderNumber}`, {
        cookie: userCookies.get(firstUserId),
      }),
      { params: Promise.resolve({ id: placed.order.orderNumber }) },
    );
    expect(orderRead.status).toBe(200);
    const snapshot = await responseJson<{
      items: Array<{ dishId: string; dishName: string; unitPrice: number }>;
    }>(orderRead);
    expect(snapshot.items).toContainEqual(
      expect.objectContaining({
        dishId: "D0001",
        dishName: originalDishName,
        unitPrice: originalDishPrice,
      }),
    );
    await database
      .update(dishes)
      .set({ name: "Updated Test Menu Name", price: (originalDishPrice ?? 1) + 99 })
      .where(eq(dishes.id, "D0001"));
    try {
      const unchangedSnapshot = await orderDetails(
        jsonRequest(`/api/orders/${placed.order.id}`, {
          cookie: userCookies.get(firstUserId),
        }),
        { params: Promise.resolve({ id: placed.order.id }) },
      );
      expect(
        (
          await responseJson<{
            items: Array<{ dishName: string; unitPrice: number }>;
          }>(unchangedSnapshot)
        ).items,
      ).toContainEqual(
        expect.objectContaining({
          dishName: originalDishName,
          unitPrice: originalDishPrice,
        }),
      );
    } finally {
      await database
        .update(dishes)
        .set({
          name: originalDishName ?? "Mysore Masala Dosa",
          price: originalDishPrice ?? 1,
        })
        .where(eq(dishes.id, "D0001"));
    }
    const crossUserRead = await orderDetails(
      jsonRequest(`/api/orders/${placed.order.id}`, {
        cookie: userCookies.get(secondUserId),
      }),
      { params: Promise.resolve({ id: placed.order.id }) },
    );
    expect(crossUserRead.status).toBe(404);

    const cancelled = await cancelOrderRoute(
      jsonRequest(`/api/orders/${placed.order.id}/cancel`, {
        method: "POST",
        cookie: userCookies.get(firstUserId),
      }),
      { params: Promise.resolve({ id: placed.order.id }) },
    );
    expect(cancelled.status).toBe(200);
    expect(
      (await responseJson<{ order: { status: string } }>(cancelled)).order.status,
    ).toBe("CANCELLED");
    const crossUserCancel = await cancelOrderRoute(
      jsonRequest(`/api/orders/${placed.order.id}/cancel`, {
        method: "POST",
        cookie: userCookies.get(secondUserId),
      }),
      { params: Promise.resolve({ id: placed.order.id }) },
    );
    expect(crossUserCancel.status).toBe(404);

    const history = await orderList(
      jsonRequest("/api/orders?page=1&limit=10", {
        cookie: userCookies.get(firstUserId),
      }),
    );
    expect(
      (await responseJson<{ orders: Array<{ id: string }> }>(history)).orders,
    ).toContainEqual(expect.objectContaining({ id: placed.order.id }));
  }, 60_000);

  it("enforces the ₹2,000 boundary and atomically requires both approvals above it", async () => {
    const [profile] = await database
      .select({ defaultBudget: userProfiles.defaultBudget })
      .from(userProfiles)
      .where(eq(userProfiles.userId, firstUserId));
    try {
      await database
        .update(userProfiles)
        .set({ defaultBudget: 5_000 })
        .where(eq(userProfiles.userId, firstUserId));

      await database
        .update(dishes)
        .set({ price: 2_000 })
        .where(eq(dishes.id, "D0001"));
      expect((await addDish(firstUserId)).status).toBe(201);
      const exactPreview = await createPreview(firstUserId);
      expect(exactPreview.total).toBe(2_000);

      const highValueOnly = await approveHighValueOrder(
        jsonRequest("/api/orders/approve-high-value", {
          method: "POST",
          cookie: userCookies.get(firstUserId),
          body: { confirmationId: exactPreview.confirmationId },
        }),
      );
      expect(highValueOnly.status).toBe(409);
      expect(
        (
          await responseJson<{ error: { code: string } }>(highValueOnly)
        ).error.code,
      ).toBe("HIGH_VALUE_APPROVAL_NOT_REQUIRED");
      expect(
        (
          await approveWith(firstUserId, exactPreview.confirmationId)
        ).status,
      ).toBe(204);

      const exactOrder = await placeWith(firstUserId, exactPreview.confirmationId);
      expect(exactOrder.status).toBe(201);
      const exactOrderBody = await responseJson<{
        order: { id: string; total: number };
      }>(exactOrder);
      expect(exactOrderBody.order.total).toBe(2_000);
      const [exactConfirmation] = await database
        .select({
          approvedAt: orderConfirmations.approvedAt,
          highValueApprovedAt: orderConfirmations.highValueApprovedAt,
        })
        .from(orderConfirmations)
        .where(
          eq(
            orderConfirmations.tokenHash,
            hashOpaqueToken(exactPreview.confirmationId),
          ),
        );
      expect(exactConfirmation.approvedAt).toBeInstanceOf(Date);
      expect(exactConfirmation.highValueApprovedAt).toBeNull();
      expect(
        (
          await cancelOrderRoute(
            jsonRequest(`/api/orders/${exactOrderBody.order.id}/cancel`, {
              method: "POST",
              cookie: userCookies.get(firstUserId),
            }),
            { params: Promise.resolve({ id: exactOrderBody.order.id }) },
          )
        ).status,
      ).toBe(200);
      expect(
        (await placeWith(firstUserId, exactPreview.confirmationId)).status,
      ).toBe(409);

      await database
        .update(dishes)
        .set({ price: 2_001 })
        .where(eq(dishes.id, "D0001"));
      expect((await addDish(firstUserId)).status).toBe(201);
      const highPreview = await createPreview(firstUserId);
      expect(highPreview.total).toBe(2_001);
      expect(
        (
          await approveHighValueOrder(
            jsonRequest("/api/orders/approve-high-value", {
              method: "POST",
              cookie: userCookies.get(firstUserId),
              body: { confirmationId: highPreview.confirmationId },
            }),
          )
        ).status,
      ).toBe(409);
      expect(
        (
          await approveHighValueOrder(
            jsonRequest("/api/orders/approve-high-value", {
              method: "POST",
              cookie: userCookies.get(secondUserId),
              body: { confirmationId: highPreview.confirmationId },
            }),
          )
        ).status,
      ).toBe(409);

      await expect(
        approveHighValueOrderConfirmation(
          firstUserId,
          highPreview.confirmationId,
          database,
          new Date(),
          2_000,
        ),
      ).rejects.toMatchObject({ code: "STALE_CONFIRMATION" });
      const amountFromClient = await approveHighValueOrder(
        jsonRequest("/api/orders/approve-high-value", {
          method: "POST",
          cookie: userCookies.get(firstUserId),
          body: { confirmationId: highPreview.confirmationId, total: 2_001 },
        }),
      );
      expect(amountFromClient.status).toBe(400);

      expect(
        (await approveWith(firstUserId, highPreview.confirmationId)).status,
      ).toBe(204);
      const ordinaryOnly = await placeWith(
        firstUserId,
        highPreview.confirmationId,
      );
      expect(ordinaryOnly.status).toBe(409);
      expect(
        (
          await responseJson<{ error: { code: string } }>(ordinaryOnly)
        ).error.code,
      ).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");
      expect(
        (
          await approveHighValueOrder(
            jsonRequest("/api/orders/approve-high-value", {
              method: "POST",
              cookie: userCookies.get(firstUserId),
              body: { confirmationId: highPreview.confirmationId },
            }),
          )
        ).status,
      ).toBe(204);

      const concurrent = await Promise.all([
        placeWith(firstUserId, highPreview.confirmationId),
        placeWith(firstUserId, highPreview.confirmationId),
      ]);
      expect(concurrent.map(({ status }) => status).sort()).toEqual([201, 409]);
      const placed = concurrent.find(({ status }) => status === 201);
      if (!placed) throw new Error("Concurrent high-value placement did not succeed.");
      const highValueOrder = await responseJson<{
        order: { id: string; total: number };
      }>(placed);
      expect(highValueOrder.order.total).toBe(2_001);
      expect(
        (await placeWith(firstUserId, highPreview.confirmationId)).status,
      ).toBe(409);
      expect(
        (
          await cancelOrderRoute(
            jsonRequest(`/api/orders/${highValueOrder.order.id}/cancel`, {
              method: "POST",
              cookie: userCookies.get(firstUserId),
            }),
            { params: Promise.resolve({ id: highValueOrder.order.id }) },
          )
        ).status,
      ).toBe(200);
    } finally {
      if (originalDishPrice !== undefined) {
        await database
          .update(dishes)
          .set({ price: originalDishPrice })
          .where(eq(dishes.id, "D0001"));
      }
      if (profile) {
        await database
          .update(userProfiles)
          .set({ defaultBudget: profile.defaultBudget })
          .where(eq(userProfiles.userId, firstUserId));
      }
    }
  }, 60_000);

  it("requires a separate browser Genie action and binds it to the user and exact total", async () => {
    const [profile] = await database
      .select({ defaultBudget: userProfiles.defaultBudget })
      .from(userProfiles)
      .where(eq(userProfiles.userId, secondUserId));
    try {
      await database
        .update(userProfiles)
        .set({ defaultBudget: 5_000 })
        .where(eq(userProfiles.userId, secondUserId));
      await database
        .update(dishes)
        .set({ price: 2_001 })
        .where(eq(dishes.id, "D0001"));
      expect((await addDish(secondUserId)).status).toBe(201);

      const preview = await createPreview(secondUserId);
      expect(preview.total).toBe(2_001);
      const ordinaryHandle = createChatOrderApprovalHandle(
        secondUserId,
        preview.confirmationId,
        preview.expiresAt,
      );
      const ordinaryResponse = await approveChatOrder(
        jsonRequest("/api/chat/approve-order", {
          method: "POST",
          cookie: userCookies.get(secondUserId),
          body: { handle: ordinaryHandle },
        }),
      );
      expect(ordinaryResponse.status).toBe(202);
      const highValueStep = await responseJson<{
        approvalRequired: string;
        total: number;
        handle: string;
      }>(ordinaryResponse);
      expect(highValueStep).toMatchObject({
        approvalRequired: "high_value",
        total: 2_001,
      });
      expect(highValueStep.handle).not.toContain(preview.confirmationId);
      const orderCountBeforeSecondAction = await database
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.userId, secondUserId));
      expect(orderCountBeforeSecondAction).toHaveLength(0);

      const [afterOrdinaryAction] = await database
        .select({
          approvedAt: orderConfirmations.approvedAt,
          highValueApprovedAt: orderConfirmations.highValueApprovedAt,
        })
        .from(orderConfirmations)
        .where(
          eq(
            orderConfirmations.tokenHash,
            hashOpaqueToken(preview.confirmationId),
          ),
        );
      expect(afterOrdinaryAction.approvedAt).toBeInstanceOf(Date);
      expect(afterOrdinaryAction.highValueApprovedAt).toBeNull();

      const wrongUser = await approveChatOrder(
        jsonRequest("/api/chat/approve-order", {
          method: "POST",
          cookie: userCookies.get(firstUserId),
          body: { handle: highValueStep.handle },
        }),
      );
      expect(wrongUser.status).toBe(409);

      const placed = await approveChatOrder(
        jsonRequest("/api/chat/approve-order", {
          method: "POST",
          cookie: userCookies.get(secondUserId),
          body: { handle: highValueStep.handle },
        }),
      );
      expect(placed.status).toBe(200);
      expect(
        (await responseJson<{ order: { total: number } }>(placed)).order.total,
      ).toBe(2_001);
    } finally {
      if (originalDishPrice !== undefined) {
        await database
          .update(dishes)
          .set({ price: originalDishPrice })
          .where(eq(dishes.id, "D0001"));
      }
      if (profile) {
        await database
          .update(userProfiles)
          .set({ defaultBudget: profile.defaultBudget })
          .where(eq(userProfiles.userId, secondUserId));
      }
    }
  }, 60_000);

  it("rejects high-value approval after cart, profile, price, or expiry changes", async () => {
    const [profile] = await database
      .select({
        address: userProfiles.address,
        defaultBudget: userProfiles.defaultBudget,
      })
      .from(userProfiles)
      .where(eq(userProfiles.userId, firstUserId));
    try {
      await database
        .update(userProfiles)
        .set({ defaultBudget: 5_000 })
        .where(eq(userProfiles.userId, firstUserId));
      await database
        .update(dishes)
        .set({ price: 2_001 })
        .where(eq(dishes.id, "D0001"));

      expect((await addDish(firstUserId)).status).toBe(201);
      let preview = await createPreview(firstUserId);
      expect((await approveWith(firstUserId, preview.confirmationId)).status).toBe(
        204,
      );
      expect((await addDish(firstUserId, "D0003")).status).toBe(201);
      let response = await approveHighValueOrder(
        jsonRequest("/api/orders/approve-high-value", {
          method: "POST",
          cookie: userCookies.get(firstUserId),
          body: { confirmationId: preview.confirmationId },
        }),
      );
      expect(response.status).toBe(409);

      preview = await createPreview(firstUserId);
      expect((await approveWith(firstUserId, preview.confirmationId)).status).toBe(
        204,
      );
      await database
        .update(userProfiles)
        .set({ address: "Changed Approval Test Address" })
        .where(eq(userProfiles.userId, firstUserId));
      response = await approveHighValueOrder(
        jsonRequest("/api/orders/approve-high-value", {
          method: "POST",
          cookie: userCookies.get(firstUserId),
          body: { confirmationId: preview.confirmationId },
        }),
      );
      expect(response.status).toBe(409);
      if (profile) {
        await database
          .update(userProfiles)
          .set({ address: profile.address })
          .where(eq(userProfiles.userId, firstUserId));
      }

      preview = await createPreview(firstUserId);
      expect((await approveWith(firstUserId, preview.confirmationId)).status).toBe(
        204,
      );
      await database
        .update(dishes)
        .set({ price: 2_002 })
        .where(eq(dishes.id, "D0001"));
      response = await approveHighValueOrder(
        jsonRequest("/api/orders/approve-high-value", {
          method: "POST",
          cookie: userCookies.get(firstUserId),
          body: { confirmationId: preview.confirmationId },
        }),
      );
      expect(response.status).toBe(409);
      await database
        .update(dishes)
        .set({ price: 2_001 })
        .where(eq(dishes.id, "D0001"));

      preview = await createPreview(firstUserId);
      expect((await approveWith(firstUserId, preview.confirmationId)).status).toBe(
        204,
      );
      await database
        .update(orderConfirmations)
        .set({ expiresAt: new Date(Date.now() - 1_000) })
        .where(
          eq(
            orderConfirmations.tokenHash,
            hashOpaqueToken(preview.confirmationId),
          ),
        );
      response = await approveHighValueOrder(
        jsonRequest("/api/orders/approve-high-value", {
          method: "POST",
          cookie: userCookies.get(firstUserId),
          body: { confirmationId: preview.confirmationId },
        }),
      );
      expect(response.status).toBe(409);
    } finally {
      if (originalDishPrice !== undefined) {
        await database
          .update(dishes)
          .set({ price: originalDishPrice })
          .where(eq(dishes.id, "D0001"));
      }
      if (profile) {
        await database
          .update(userProfiles)
          .set({
            address: profile.address,
            defaultBudget: profile.defaultBudget,
          })
          .where(eq(userProfiles.userId, firstUserId));
      }
    }
  }, 60_000);

  it("rejects closed restaurants and records timestamp-driven simulator events", async () => {
    await database
      .update(restaurants)
      .set({ isOpen: false })
      .where(eq(restaurants.id, "R001"));
    try {
      expect((await addDish(firstUserId)).status).toBe(409);
    } finally {
      await database
        .update(restaurants)
        .set({ isOpen: true })
        .where(eq(restaurants.id, "R001"));
    }

    expect((await addDish(firstUserId)).status).toBe(201);
    await database
      .update(restaurants)
      .set({ isOpen: false })
      .where(eq(restaurants.id, "R001"));
    try {
      const closedPreview = await orderPreview(
        jsonRequest("/api/orders/preview", {
          method: "POST",
          cookie: userCookies.get(firstUserId),
        }),
      );
      expect(closedPreview.status).toBe(409);
    } finally {
      await database
        .update(restaurants)
        .set({ isOpen: true })
        .where(eq(restaurants.id, "R001"));
    }

    const preview = await createPreview(firstUserId);
    expect((await approveWith(firstUserId, preview.confirmationId)).status).toBe(204);
    await database
      .update(restaurants)
      .set({ isOpen: false })
      .where(eq(restaurants.id, "R001"));
    try {
      expect((await placeWith(firstUserId, preview.confirmationId)).status).toBe(409);
    } finally {
      await database
        .update(restaurants)
        .set({ isOpen: true })
        .where(eq(restaurants.id, "R001"));
    }
    const placedResponse = await placeWith(firstUserId, preview.confirmationId);
    expect(placedResponse.status).toBe(201);
    const placed = await responseJson<{
      order: { id: string; status: string; placedAt: string };
    }>(placedResponse);

    const preparationTransitions = await advanceOrderStatuses(
      database,
      new Date(new Date(placed.order.placedAt).getTime() + 4 * 60 * 1_000),
      1,
      [placed.order.id],
    );
    expect(preparationTransitions).toBe(2);
    const beforeDeliveryCancellation = await cancelOrderRoute(
      jsonRequest(`/api/orders/${placed.order.id}/cancel`, {
        method: "POST",
        cookie: userCookies.get(firstUserId),
      }),
      { params: Promise.resolve({ id: placed.order.id }) },
    );
    expect(beforeDeliveryCancellation.status).toBe(409);

    const deliveryTransitions = await advanceOrderStatuses(
      database,
      new Date(new Date(placed.order.placedAt).getTime() + 48 * 60 * 60 * 1_000),
      1,
      [placed.order.id],
    );
    expect(preparationTransitions + deliveryTransitions).toBe(4);
    const tracked = await orderDetails(
      jsonRequest(`/api/orders/${placed.order.id}`, {
        cookie: userCookies.get(firstUserId),
      }),
      { params: Promise.resolve({ id: placed.order.id }) },
    );
    const trackedBody = await responseJson<{
      order: { status: string };
      statusHistory: Array<{ toStatus: string }>;
    }>(tracked);
    expect(trackedBody.order.status).toBe("DELIVERED");
    expect(trackedBody.statusHistory.map(({ toStatus }) => toStatus)).toEqual([
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    ]);

    const lateCancellation = await cancelOrderRoute(
      jsonRequest(`/api/orders/${placed.order.id}/cancel`, {
        method: "POST",
        cookie: userCookies.get(firstUserId),
      }),
      { params: Promise.resolve({ id: placed.order.id }) },
    );
    expect(lateCancellation.status).toBe(409);

    const invalidLocator = await orderDetails(
      jsonRequest("/api/orders/not-an-order", {
        cookie: userCookies.get(firstUserId),
      }),
      { params: Promise.resolve({ id: "not-an-order" }) },
    );
    expect(invalidLocator.status).toBe(400);
  }, 30_000);
});
