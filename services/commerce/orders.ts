import { randomUUID } from "node:crypto";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  isNotNull,
  sql,
} from "drizzle-orm";
import {
  getDb,
  type Database,
  type DatabaseTransaction,
} from "../../db/client";
import {
  calculateEta,
  createCartFingerprint,
  isValidOrderTransition,
  normalizeAllergens,
  scheduledOrderTransitions,
  type OrderStatus,
} from "../../domain/commerce";
import {
  cartItems,
  carts,
  dishes,
  orderConfirmations,
  orderItems,
  orders,
  orderStatusEvents,
  restaurants,
  userProfiles,
} from "../../db/schema";
import { getDeliverySpeedKmh } from "../../lib/server/commerce-config";
import { ApiError } from "../../lib/server/api-error";
import { createOpaqueToken, hashOpaqueToken } from "../../lib/server/security";
import type { PaginationInput } from "../../lib/server/commerce-validation";
import {
  assertDishAllowedForUser,
  assertRestaurantCanAcceptOrders,
  loadCommerceProfile,
  requireDeliveryDetails,
  requireProfile,
} from "./shared";

export const ORDER_CONFIRMATION_LIFETIME_MS = 5 * 60 * 1_000;
export const HIGH_VALUE_ORDER_THRESHOLD = 2_000;

interface OrderSnapshot {
  cartId: string;
  profile: NonNullable<Awaited<ReturnType<typeof loadCommerceProfile>>>;
  restaurant: {
    id: string;
    name: string;
    isOpen: boolean;
    openHours: string;
    lat: number;
    lng: number;
  };
  delivery: ReturnType<typeof requireDeliveryDetails>;
  items: Array<{
    cartItemId: string;
    dishId: string;
    name: string;
    price: number;
    quantity: number;
    lineTotal: number;
    prepMinutes: number;
    vegType: "veg" | "egg" | "nonveg";
    jainFriendly: boolean;
    allergens: string[];
    allergenDataComplete: boolean;
  }>;
  subtotal: number;
  estimatedDelivery: ReturnType<typeof calculateEta>;
  fingerprint: string;
}

async function buildOrderSnapshot(
  transaction: DatabaseTransaction,
  userId: string,
  now: Date,
): Promise<OrderSnapshot> {
  await transaction
    .select({ userId: userProfiles.userId })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId))
    .for("update")
    .limit(1);
  const profile = requireProfile(await loadCommerceProfile(userId, transaction));
  const delivery = requireDeliveryDetails(profile);
  const [cart] = await transaction
    .select({ id: carts.id, restaurantId: carts.restaurantId })
    .from(carts)
    .where(and(eq(carts.userId, userId), eq(carts.status, "active")))
    .for("update")
    .limit(1);
  if (!cart) throw new ApiError(409, "CART_NOT_FOUND", "There is no active cart to order.");

  const rows = await transaction
    .select({
      cartItemId: cartItems.id,
      dishId: dishes.id,
      restaurantId: dishes.restaurantId,
      name: dishes.name,
      price: dishes.price,
      quantity: cartItems.quantity,
      prepMinutes: dishes.prepMinutes,
      vegType: dishes.vegType,
      jainFriendly: dishes.jainFriendly,
      allergens: dishes.allergens,
      allergenDataComplete: dishes.allergenDataComplete,
      restaurantName: restaurants.name,
      isOpen: restaurants.isOpen,
      openHours: restaurants.openHours,
      lat: restaurants.lat,
      lng: restaurants.lng,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(cartItems.cartId, cart.id))
    .orderBy(cartItems.dishId)
    .for("share");
  if (rows.length === 0) throw new ApiError(409, "CART_EMPTY", "Add an item before ordering.");

  const first = rows[0];
  if (
    !cart.restaurantId ||
    rows.some((row) => row.restaurantId !== cart.restaurantId)
  ) {
    throw new ApiError(
      409,
      "CART_RESTAURANT_CONFLICT",
      "The cart must contain items from exactly one restaurant.",
    );
  }

  const restaurant = {
    id: first.restaurantId,
    name: first.restaurantName,
    isOpen: first.isOpen,
    openHours: first.openHours,
    lat: first.lat,
    lng: first.lng,
  };
  assertRestaurantCanAcceptOrders(restaurant, now);

  const items = rows.map((row) => {
    assertDishAllowedForUser({ ...row, id: row.dishId }, profile);
    return {
      cartItemId: row.cartItemId,
      dishId: row.dishId,
      name: row.name,
      price: row.price,
      quantity: row.quantity,
      lineTotal: row.price * row.quantity,
      prepMinutes: row.prepMinutes,
      vegType: row.vegType,
      jainFriendly: row.jainFriendly,
      allergens: row.allergens,
      allergenDataComplete: row.allergenDataComplete,
    };
  });
  const subtotal = items.reduce((total, item) => total + item.lineTotal, 0);
  if (!Number.isSafeInteger(subtotal)) {
    throw new ApiError(422, "ORDER_TOTAL_INVALID", "The calculated order total is invalid.");
  }

  const deliveryPoint =
    delivery.latitude === null || delivery.longitude === null
      ? null
      : { latitude: delivery.latitude, longitude: delivery.longitude };
  const estimatedDelivery = calculateEta(
    Math.max(...items.map(({ prepMinutes }) => prepMinutes)),
    { latitude: restaurant.lat, longitude: restaurant.lng },
    deliveryPoint,
    getDeliverySpeedKmh(),
  );
  const fingerprint = createCartFingerprint({
    userId,
    cartId: cart.id,
    restaurantId: restaurant.id,
    items: items.map(({ dishId, name, price, quantity }) => ({
      dishId,
      name,
      price,
      quantity,
    })),
    delivery,
    diet: profile.diet,
    allergens: normalizeAllergens(profile.allergens),
  });

  return {
    cartId: cart.id,
    profile,
    restaurant,
    delivery,
    items,
    subtotal,
    estimatedDelivery,
    fingerprint,
  };
}

export interface OrderPreview {
  restaurant: { id: string; name: string };
  items: Array<{
    dishId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  subtotal: number;
  charges: [];
  total: number;
  estimatedDelivery: ReturnType<typeof calculateEta>;
  confirmationId: string;
  expiresAt: string;
}

export async function previewOrder(
  userId: string,
  database: Database = getDb(),
  now = new Date(),
): Promise<OrderPreview> {
  return database.transaction(async (transaction) => {
    const snapshot = await buildOrderSnapshot(transaction, userId, now);
    const expiresAt = new Date(now.getTime() + ORDER_CONFIRMATION_LIFETIME_MS);
    await transaction
      .update(orderConfirmations)
      .set({ invalidatedAt: now })
      .where(
        and(
          eq(orderConfirmations.userId, userId),
          eq(orderConfirmations.cartId, snapshot.cartId),
          isNull(orderConfirmations.consumedAt),
          isNull(orderConfirmations.invalidatedAt),
        ),
      );

    let confirmationId: string | null = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const candidate = createOpaqueToken();
      const inserted = await transaction
        .insert(orderConfirmations)
        .values({
          userId,
          cartId: snapshot.cartId,
          tokenHash: hashOpaqueToken(candidate),
          cartFingerprint: snapshot.fingerprint,
          total: snapshot.subtotal,
          expiresAt,
        })
        .onConflictDoNothing({ target: orderConfirmations.tokenHash })
        .returning({ id: orderConfirmations.id });
      if (inserted.length === 1) {
        confirmationId = candidate;
        break;
      }
    }
    if (!confirmationId) {
      throw new ApiError(503, "CONFIRMATION_UNAVAILABLE", "An order confirmation could not be created.");
    }

    return {
      restaurant: {
        id: snapshot.restaurant.id,
        name: snapshot.restaurant.name,
      },
      items: snapshot.items.map((item) => ({
        dishId: item.dishId,
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.price,
        lineTotal: item.lineTotal,
      })),
      subtotal: snapshot.subtotal,
      charges: [],
      total: snapshot.subtotal,
      estimatedDelivery: snapshot.estimatedDelivery,
      confirmationId,
      expiresAt: expiresAt.toISOString(),
    };
  });
}

export async function approveOrderConfirmation(
  userId: string,
  confirmationId: string,
  database: Database = getDb(),
  now = new Date(),
): Promise<OrderConfirmationApprovalState> {
  return recordOrderConfirmationApprovals(
    userId,
    confirmationId,
    { ordinary: true, highValue: false },
    database,
    now,
  );
}

export interface OrderConfirmationApprovalState {
  total: number;
  requiresHighValueApproval: boolean;
  expiresAt: string;
}

export interface RecordOrderConfirmationApprovals {
  ordinary: boolean;
  highValue: boolean;
  expectedTotal?: number;
  expectedCartFingerprint?: string;
}

async function loadActiveOrderConfirmation(
  transaction: DatabaseTransaction,
  userId: string,
  confirmationId: string,
  now: Date,
) {
  const tokenHash = hashOpaqueToken(confirmationId);
  const [candidate] = await transaction
    .select({ id: orderConfirmations.id })
    .from(orderConfirmations)
    .where(
      and(
        eq(orderConfirmations.tokenHash, tokenHash),
        eq(orderConfirmations.userId, userId),
      ),
    )
    .limit(1);
  if (!candidate) {
    throw new ApiError(
      409,
      "INVALID_CONFIRMATION",
      "This order confirmation is invalid, expired, or already used. Preview the order again.",
    );
  }

  const snapshot = await buildOrderSnapshot(transaction, userId, now);
  const [confirmation] = await transaction
    .select()
    .from(orderConfirmations)
    .where(
      and(
        eq(orderConfirmations.id, candidate.id),
        eq(orderConfirmations.userId, userId),
      ),
    )
    .for("update")
    .limit(1);

  if (
    !confirmation ||
    confirmation.expiresAt <= now ||
    confirmation.consumedAt ||
    confirmation.invalidatedAt
  ) {
    throw new ApiError(
      409,
      "INVALID_CONFIRMATION",
      "This order confirmation is invalid, expired, or already used. Preview the order again.",
    );
  }
  if (
    confirmation.cartId !== snapshot.cartId ||
    confirmation.cartFingerprint !== snapshot.fingerprint ||
    confirmation.total !== snapshot.subtotal
  ) {
    throw new ApiError(
      409,
      "STALE_CONFIRMATION",
      "The cart, price, preferences, or delivery details changed. Preview the order again.",
    );
  }

  return { confirmation, snapshot };
}

export async function getOrderConfirmationForApproval(
  userId: string,
  confirmationId: string,
  database: Database = getDb(),
  now = new Date(),
): Promise<{
  confirmationHash: string;
  cartFingerprint: string;
  total: number;
  expiresAt: string;
  requiresHighValueApproval: boolean;
}> {
  return database.transaction(async (transaction) => {
    const { confirmation, snapshot } = await loadActiveOrderConfirmation(
      transaction,
      userId,
      confirmationId,
      now,
    );
    return {
      confirmationHash: confirmation.tokenHash,
      cartFingerprint: snapshot.fingerprint,
      total: snapshot.subtotal,
      expiresAt: confirmation.expiresAt.toISOString(),
      requiresHighValueApproval:
        snapshot.subtotal > HIGH_VALUE_ORDER_THRESHOLD,
    };
  });
}

export async function recordOrderConfirmationApprovals(
  userId: string,
  confirmationId: string,
  approvals: RecordOrderConfirmationApprovals,
  database: Database = getDb(),
  now = new Date(),
): Promise<OrderConfirmationApprovalState> {
  if (!approvals.ordinary && !approvals.highValue) {
    throw new ApiError(422, "INVALID_APPROVAL", "An explicit approval is required.");
  }

  return database.transaction(async (transaction) => {
    const { confirmation, snapshot } = await loadActiveOrderConfirmation(
      transaction,
      userId,
      confirmationId,
      now,
    );
    const requiresHighValueApproval =
      snapshot.subtotal > HIGH_VALUE_ORDER_THRESHOLD;

    if (
      (approvals.expectedTotal !== undefined &&
        approvals.expectedTotal !== snapshot.subtotal) ||
      (approvals.expectedCartFingerprint !== undefined &&
        approvals.expectedCartFingerprint !== snapshot.fingerprint)
    ) {
      throw new ApiError(
        409,
        "STALE_CONFIRMATION",
        "The cart, price, preferences, or delivery details changed. Preview the order again.",
      );
    }
    if (approvals.highValue && !requiresHighValueApproval) {
      throw new ApiError(
        409,
        "HIGH_VALUE_APPROVAL_NOT_REQUIRED",
        "This order does not require high-value approval.",
      );
    }
    if (
      approvals.highValue &&
      !confirmation.approvedAt &&
      !approvals.ordinary
    ) {
      throw new ApiError(
        409,
        "ORDER_APPROVAL_REQUIRED",
        "The ordinary order approval must be recorded first.",
      );
    }

    const updates: {
      approvedAt?: Date;
      highValueApprovedAt?: Date;
    } = {};
    if (approvals.ordinary && !confirmation.approvedAt) {
      updates.approvedAt = now;
    }
    if (approvals.highValue && !confirmation.highValueApprovedAt) {
      updates.highValueApprovedAt = now;
    }
    if (Object.keys(updates).length > 0) {
      const [updated] = await transaction
        .update(orderConfirmations)
        .set(updates)
        .where(
          and(
            eq(orderConfirmations.id, confirmation.id),
            eq(orderConfirmations.userId, userId),
            eq(orderConfirmations.total, snapshot.subtotal),
            gt(orderConfirmations.expiresAt, now),
            isNull(orderConfirmations.consumedAt),
            isNull(orderConfirmations.invalidatedAt),
          ),
        )
        .returning({ id: orderConfirmations.id });
      if (!updated) {
        throw new ApiError(
          409,
          "INVALID_CONFIRMATION",
          "This order confirmation is invalid, expired, or already used. Preview the order again.",
        );
      }
    }

    return {
      total: snapshot.subtotal,
      requiresHighValueApproval,
      expiresAt: confirmation.expiresAt.toISOString(),
    };
  });
}

export async function approveHighValueOrderConfirmation(
  userId: string,
  confirmationId: string,
  database: Database = getDb(),
  now = new Date(),
  expectedTotal?: number,
): Promise<OrderConfirmationApprovalState> {
  return recordOrderConfirmationApprovals(
    userId,
    confirmationId,
    {
      ordinary: false,
      highValue: true,
      ...(expectedTotal === undefined ? {} : { expectedTotal }),
    },
    database,
    now,
  );
}

export async function placeOrder(
  userId: string,
  confirmationId: string,
  database: Database = getDb(),
  now = new Date(),
): Promise<{
  id: string;
  orderNumber: string;
  status: OrderStatus;
  subtotal: number;
  total: number;
  estimatedDeliveryMinutes: number | null;
  placedAt: string;
}> {
  return database.transaction(async (transaction) => {
    const { confirmation, snapshot } = await loadActiveOrderConfirmation(
      transaction,
      userId,
      confirmationId,
      now,
    );
    if (!confirmation.approvedAt) {
      throw new ApiError(
        409,
        "INVALID_CONFIRMATION",
        "This order confirmation is invalid, expired, or already used. Preview the order again.",
      );
    }
    if (
      snapshot.subtotal > HIGH_VALUE_ORDER_THRESHOLD &&
      !confirmation.highValueApprovedAt
    ) {
      throw new ApiError(
        409,
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        "A separate approval is required for this order total before it can be placed.",
      );
    }

    const consumed = await transaction
      .update(orderConfirmations)
      .set({ consumedAt: now })
      .where(
        and(
          eq(orderConfirmations.id, confirmation.id),
          eq(orderConfirmations.userId, userId),
          eq(orderConfirmations.cartId, snapshot.cartId),
          eq(orderConfirmations.total, snapshot.subtotal),
          gt(orderConfirmations.expiresAt, now),
          isNotNull(orderConfirmations.approvedAt),
          ...(snapshot.subtotal > HIGH_VALUE_ORDER_THRESHOLD
            ? [isNotNull(orderConfirmations.highValueApprovedAt)]
            : []),
          isNull(orderConfirmations.consumedAt),
          isNull(orderConfirmations.invalidatedAt),
        ),
      )
      .returning({ id: orderConfirmations.id });
    if (consumed.length !== 1) {
      throw new ApiError(
        409,
        "INVALID_CONFIRMATION",
        "This order confirmation is invalid, expired, or already used. Preview the order again.",
      );
    }

    const placedAt = now;
    const orderNumber = `TG-${randomUUID().replace(/-/g, "").toUpperCase()}`;
    const [order] = await transaction
      .insert(orders)
      .values({
        orderNumber,
        userId,
        cartId: snapshot.cartId,
        restaurantId: snapshot.restaurant.id,
        restaurantName: snapshot.restaurant.name,
        status: "PLACED",
        subtotal: snapshot.subtotal,
        total: snapshot.subtotal,
        deliveryContactName: snapshot.delivery.contactName,
        deliveryAddress: snapshot.delivery.address,
        deliveryCity: snapshot.delivery.city,
        deliveryLatitude: snapshot.delivery.latitude,
        deliveryLongitude: snapshot.delivery.longitude,
        estimatedDeliveryMinutes: snapshot.estimatedDelivery.minutes,
        placedAt,
        statusChangedAt: placedAt,
        updatedAt: placedAt,
      })
      .returning({
        id: orders.id,
        orderNumber: orders.orderNumber,
        status: orders.status,
        subtotal: orders.subtotal,
        total: orders.total,
        estimatedDeliveryMinutes: orders.estimatedDeliveryMinutes,
        placedAt: orders.placedAt,
      });

    await transaction.insert(orderItems).values(
      snapshot.items.map((item) => ({
        orderId: order.id,
        dishId: item.dishId,
        dishName: item.name,
        unitPrice: item.price,
        quantity: item.quantity,
        lineTotal: item.lineTotal,
      })),
    );
    await transaction.insert(orderStatusEvents).values({
      orderId: order.id,
      fromStatus: null,
      toStatus: "PLACED",
      createdAt: placedAt,
    });
    await transaction
      .update(carts)
      .set({ status: "closed", closedAt: placedAt, updatedAt: placedAt })
      .where(eq(carts.id, snapshot.cartId));
    await transaction
      .update(orderConfirmations)
      .set({ invalidatedAt: now })
      .where(
        and(
          eq(orderConfirmations.userId, userId),
          eq(orderConfirmations.cartId, snapshot.cartId),
          isNull(orderConfirmations.consumedAt),
          isNull(orderConfirmations.invalidatedAt),
        ),
      );

    return {
      ...order,
      placedAt: order.placedAt.toISOString(),
    };
  });
}

export async function listOrders(
  userId: string,
  input: PaginationInput,
  database: Database = getDb(),
): Promise<{ orders: Array<typeof orders.$inferSelect>; total: number; page: number; limit: number }> {
  const [countRow] = await database
    .select({ count: sql<number>`count(*)` })
    .from(orders)
    .where(eq(orders.userId, userId));
  const userOrders = await database
    .select()
    .from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.placedAt), desc(orders.id))
    .limit(input.limit)
    .offset((input.page - 1) * input.limit);

  return {
    orders: userOrders,
    total: Number(countRow.count),
    page: input.page,
    limit: input.limit,
  };
}

export async function getOrder(
  userId: string,
  locator: string,
  database: Database = getDb(),
): Promise<{
  order: typeof orders.$inferSelect;
  items: Array<typeof orderItems.$inferSelect>;
  statusHistory: Array<typeof orderStatusEvents.$inferSelect>;
  estimatedDeliveryAt: string | null;
} | null> {
  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      locator,
    );
  const [order] = await database
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.userId, userId),
        isUuid ? eq(orders.id, locator) : eq(orders.orderNumber, locator),
      ),
    )
    .limit(1);
  if (!order) return null;

  const [items, statusHistory] = await Promise.all([
    database
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id))
      .orderBy(asc(orderItems.createdAt), asc(orderItems.id)),
    database
      .select()
      .from(orderStatusEvents)
      .where(eq(orderStatusEvents.orderId, order.id))
      .orderBy(asc(orderStatusEvents.createdAt), asc(orderStatusEvents.id)),
  ]);
  const estimatedDeliveryAt =
    order.estimatedDeliveryMinutes === null
      ? null
      : new Date(
          order.placedAt.getTime() + order.estimatedDeliveryMinutes * 60_000,
        ).toISOString();

  return { order, items, statusHistory, estimatedDeliveryAt };
}

export async function cancelOrder(
  userId: string,
  locator: string,
  database: Database = getDb(),
  now = new Date(),
): Promise<typeof orders.$inferSelect> {
  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      locator,
    );
  return database.transaction(async (transaction) => {
    const [order] = await transaction
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.userId, userId),
          isUuid ? eq(orders.id, locator) : eq(orders.orderNumber, locator),
        ),
      )
      .for("update")
      .limit(1);
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");

    if (!isValidOrderTransition(order.status, "CANCELLED")) {
      throw new ApiError(
        409,
        "ORDER_NOT_CANCELLABLE",
        "An order can only be cancelled before preparation begins.",
      );
    }

    const [updated] = await transaction
      .update(orders)
      .set({
        status: "CANCELLED",
        statusChangedAt: now,
        updatedAt: now,
      })
      .where(and(eq(orders.id, order.id), eq(orders.status, order.status)))
      .returning();
    if (!updated) {
      throw new ApiError(409, "ORDER_STATUS_CHANGED", "The order status changed. Refresh and try again.");
    }

    await transaction.insert(orderStatusEvents).values({
      orderId: order.id,
      fromStatus: order.status,
      toStatus: "CANCELLED",
      createdAt: now,
    });
    return updated;
  });
}

export async function advanceOrderStatuses(
  database: Database = getDb(),
  now = new Date(),
  speedMultiplier: number,
  orderIds?: readonly string[],
): Promise<number> {
  if (!Number.isFinite(speedMultiplier) || speedMultiplier <= 0) {
    throw new RangeError("Order simulator speed must be a positive finite number");
  }
  return database.transaction(async (transaction) => {
    const activeStatusCondition = inArray(orders.status, [
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
    ]);
    const activeOrders = await transaction
      .select()
      .from(orders)
      .where(
        orderIds === undefined
          ? activeStatusCondition
          : and(activeStatusCondition, inArray(orders.id, [...orderIds])),
      )
      .for("update");
    let transitions = 0;

    for (const order of activeOrders) {
      const milestones = scheduledOrderTransitionsForOrder(
        order.placedAt,
        order.estimatedDeliveryMinutes,
        speedMultiplier,
      );
      let current = order.status;
      for (const milestone of milestones) {
        if (milestone.at > now) break;
        if (!isValidOrderTransition(current, milestone.status)) continue;

        const [updated] = await transaction
          .update(orders)
          .set({
            status: milestone.status,
            statusChangedAt: milestone.at,
            updatedAt: milestone.at,
          })
          .where(and(eq(orders.id, order.id), eq(orders.status, current)))
          .returning({ id: orders.id });
        if (!updated) break;

        await transaction.insert(orderStatusEvents).values({
          orderId: order.id,
          fromStatus: current,
          toStatus: milestone.status,
          createdAt: milestone.at,
        });
        transitions += 1;
        current = milestone.status;
      }
    }

    return transitions;
  });
}

function scheduledOrderTransitionsForOrder(
  placedAt: Date,
  estimatedDeliveryMinutes: number | null,
  speedMultiplier: number,
): Array<{ status: Exclude<OrderStatus, "CANCELLED">; at: Date }> {
  return scheduledOrderTransitions(placedAt, estimatedDeliveryMinutes, speedMultiplier);
}
