import { and, eq, isNull, sql } from "drizzle-orm";
import {
  getDb,
  type Database,
  type DatabaseTransaction,
} from "../../db/client";
import {
  cartItems,
  carts,
  dishes,
  orderConfirmations,
  restaurants,
} from "../../db/schema";
import { ApiError } from "../../lib/server/api-error";
import type { AddCartItemInput, UpdateCartItemInput } from "../../lib/server/commerce-validation";
import {
  assertDishAllowedForUser,
  assertRestaurantCanAcceptOrders,
  loadCommerceProfile,
  requireProfile,
} from "./shared";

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

async function invalidateConfirmations(
  transaction: DatabaseTransaction,
  userId: string,
  cartId: string,
  now: Date,
): Promise<void> {
  await transaction
    .update(orderConfirmations)
    .set({ invalidatedAt: now })
    .where(
      and(
        eq(orderConfirmations.userId, userId),
        eq(orderConfirmations.cartId, cartId),
        isNull(orderConfirmations.consumedAt),
        isNull(orderConfirmations.invalidatedAt),
      ),
    );
}

export async function getCurrentCart(
  userId: string,
  database: Database = getDb(),
): Promise<CartView | null> {
  const [cart] = await database
    .select({ id: carts.id, restaurantId: carts.restaurantId })
    .from(carts)
    .where(and(eq(carts.userId, userId), eq(carts.status, "active")))
    .limit(1);
  if (!cart) return null;

  const [restaurant] = cart.restaurantId
    ? await database
        .select({ id: restaurants.id, name: restaurants.name })
        .from(restaurants)
        .where(eq(restaurants.id, cart.restaurantId))
        .limit(1)
    : [];
  const rows = await database
    .select({
      id: cartItems.id,
      dishId: dishes.id,
      name: dishes.name,
      quantity: cartItems.quantity,
      unitPrice: dishes.price,
      addedAtPrice: cartItems.unitPriceSnapshot,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.cartId, cart.id))
    .orderBy(cartItems.createdAt, cartItems.id);
  const items = rows.map((item) => ({
    ...item,
    lineTotal: item.quantity * item.unitPrice,
  }));
  const subtotal = items.reduce((total, item) => total + item.lineTotal, 0);

  return {
    id: cart.id,
    restaurant: restaurant ?? null,
    items,
    subtotal,
    total: subtotal,
  };
}

export async function addCartItem(
  userId: string,
  input: AddCartItemInput,
  database: Database = getDb(),
  now = new Date(),
): Promise<CartView> {
  await database.transaction(async (transaction) => {
    const profile = requireProfile(await loadCommerceProfile(userId, transaction));
    const [dish] = await transaction
      .select({
        id: dishes.id,
        restaurantId: dishes.restaurantId,
        name: dishes.name,
        price: dishes.price,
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
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(eq(dishes.id, input.dishId))
      .limit(1);
    if (!dish) throw new ApiError(404, "DISH_NOT_FOUND", "Dish not found.");
    if (input.restaurantId && input.restaurantId !== dish.restaurantId) {
      throw new ApiError(
        404,
        "DISH_NOT_IN_RESTAURANT",
        "The selected dish does not belong to the selected restaurant.",
      );
    }

    let [cart] = await transaction
      .select({ id: carts.id, restaurantId: carts.restaurantId })
      .from(carts)
      .where(and(eq(carts.userId, userId), eq(carts.status, "active")))
      .for("update")
      .limit(1);

    if (!cart) {
      const [created] = await transaction
        .insert(carts)
        .values({ userId, restaurantId: dish.restaurantId })
        .onConflictDoNothing()
        .returning({ id: carts.id, restaurantId: carts.restaurantId });
      cart = created;
      if (!cart) {
        [cart] = await transaction
          .select({ id: carts.id, restaurantId: carts.restaurantId })
          .from(carts)
          .where(and(eq(carts.userId, userId), eq(carts.status, "active")))
          .for("update")
          .limit(1);
      }
    }

    if (!cart) throw new ApiError(409, "CART_UNAVAILABLE", "An active cart could not be created.");
    if (cart.restaurantId && cart.restaurantId !== dish.restaurantId) {
      throw new ApiError(
        409,
        "CART_RESTAURANT_CONFLICT",
        "Your cart already contains items from another restaurant. Remove them or clear the cart first.",
      );
    }
    assertRestaurantCanAcceptOrders(
      {
        id: dish.restaurantId,
        name: dish.restaurantName,
        isOpen: dish.isOpen,
        openHours: dish.openHours,
        lat: dish.lat,
        lng: dish.lng,
      },
      now,
    );
    assertDishAllowedForUser(dish, profile);

    const [existing] = await transaction
      .select({ id: cartItems.id, quantity: cartItems.quantity })
      .from(cartItems)
      .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dish.id)))
      .limit(1);
    const quantity = (existing?.quantity ?? 0) + input.quantity;
    if (quantity > 99) {
      throw new ApiError(400, "INVALID_QUANTITY", "A dish quantity cannot exceed 99.");
    }

    if (existing) {
      await transaction
        .update(cartItems)
        .set({ quantity, unitPriceSnapshot: dish.price, updatedAt: now })
        .where(eq(cartItems.id, existing.id));
    } else {
      await transaction.insert(cartItems).values({
        cartId: cart.id,
        dishId: dish.id,
        quantity,
        unitPriceSnapshot: dish.price,
      });
    }
    await transaction
      .update(carts)
      .set({ restaurantId: dish.restaurantId, updatedAt: now })
      .where(eq(carts.id, cart.id));
    await invalidateConfirmations(transaction, userId, cart.id, now);
  });

  const cart = await getCurrentCart(userId, database);
  if (!cart) throw new ApiError(500, "CART_UNAVAILABLE", "The active cart could not be loaded.");
  return cart;
}

export async function updateCartItem(
  userId: string,
  itemId: string,
  input: UpdateCartItemInput,
  database: Database = getDb(),
  now = new Date(),
): Promise<CartView> {
  await database.transaction(async (transaction) => {
    const profile = requireProfile(await loadCommerceProfile(userId, transaction));
    const [cart] = await transaction
      .select({ id: carts.id })
      .from(carts)
      .where(and(eq(carts.userId, userId), eq(carts.status, "active")))
      .for("update")
      .limit(1);
    if (!cart) throw new ApiError(404, "CART_NOT_FOUND", "Active cart not found.");

    const [item] = await transaction
      .select({
        id: cartItems.id,
        dishId: dishes.id,
        restaurantId: dishes.restaurantId,
        name: dishes.name,
        price: dishes.price,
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
      .where(and(eq(cartItems.id, itemId), eq(cartItems.cartId, cart.id)))
      .limit(1);
    if (!item) throw new ApiError(404, "CART_ITEM_NOT_FOUND", "Cart item not found.");

    assertRestaurantCanAcceptOrders(
      {
        id: item.restaurantId,
        name: item.restaurantName,
        isOpen: item.isOpen,
        openHours: item.openHours,
        lat: item.lat,
        lng: item.lng,
      },
      now,
    );
    assertDishAllowedForUser(item, profile);

    await transaction
      .update(cartItems)
      .set({
        quantity: input.quantity,
        unitPriceSnapshot: item.price,
        updatedAt: now,
      })
      .where(eq(cartItems.id, item.id));
    await transaction
      .update(carts)
      .set({ updatedAt: now })
      .where(eq(carts.id, cart.id));
    await invalidateConfirmations(transaction, userId, cart.id, now);
  });

  const cart = await getCurrentCart(userId, database);
  if (!cart) throw new ApiError(500, "CART_UNAVAILABLE", "The active cart could not be loaded.");
  return cart;
}

export async function removeCartItem(
  userId: string,
  itemId: string,
  database: Database = getDb(),
  now = new Date(),
): Promise<CartView> {
  await database.transaction(async (transaction) => {
    const [cart] = await transaction
      .select({ id: carts.id })
      .from(carts)
      .where(and(eq(carts.userId, userId), eq(carts.status, "active")))
      .for("update")
      .limit(1);
    if (!cart) throw new ApiError(404, "CART_NOT_FOUND", "Active cart not found.");

    const deleted = await transaction
      .delete(cartItems)
      .where(and(eq(cartItems.id, itemId), eq(cartItems.cartId, cart.id)))
      .returning({ id: cartItems.id });
    if (deleted.length === 0) {
      throw new ApiError(404, "CART_ITEM_NOT_FOUND", "Cart item not found.");
    }

    const [remaining] = await transaction
      .select({ count: sql<number>`count(*)` })
      .from(cartItems)
      .where(eq(cartItems.cartId, cart.id));
    if (Number(remaining.count) === 0) {
      await transaction
        .update(carts)
        .set({ restaurantId: null, updatedAt: now })
        .where(eq(carts.id, cart.id));
    } else {
      await transaction
        .update(carts)
        .set({ updatedAt: now })
        .where(eq(carts.id, cart.id));
    }
    await invalidateConfirmations(transaction, userId, cart.id, now);
  });

  const cart = await getCurrentCart(userId, database);
  if (!cart) throw new ApiError(500, "CART_UNAVAILABLE", "The active cart could not be loaded.");
  return cart;
}

export async function clearCart(
  userId: string,
  database: Database = getDb(),
  now = new Date(),
): Promise<CartView | null> {
  await database.transaction(async (transaction) => {
    const [cart] = await transaction
      .select({ id: carts.id })
      .from(carts)
      .where(and(eq(carts.userId, userId), eq(carts.status, "active")))
      .for("update")
      .limit(1);
    if (!cart) return;

    await transaction.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await transaction
      .update(carts)
      .set({ restaurantId: null, updatedAt: now })
      .where(eq(carts.id, cart.id));
    await invalidateConfirmations(transaction, userId, cart.id, now);
  });
  return getCurrentCart(userId, database);
}
