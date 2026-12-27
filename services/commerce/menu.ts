import { and, eq, gte, lte } from "drizzle-orm";
import { isDishAllowed } from "../../domain/commerce";
import { getDb, type Database } from "../../db/client";
import { dishes, restaurants } from "../../db/schema";
import { ApiError } from "../../lib/server/api-error";
import type { MenuFilterInput } from "../../lib/server/commerce-validation";

export async function getRestaurantMenu(
  restaurantId: string,
  input: MenuFilterInput,
  database: Database = getDb(),
): Promise<{
  restaurant: { id: string; name: string; city: string; cuisine: string };
  dishes: Array<{
    id: string;
    name: string;
    price: number;
    vegType: string;
    jainFriendly: boolean;
    spiceLevel: number;
    allergens: string[];
    prepMinutes: number;
    rating: number;
  }>;
  total: number;
  page: number;
  limit: number;
}> {
  const [restaurant] = await database
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      cuisine: restaurants.cuisine,
    })
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1);
  if (!restaurant) throw new ApiError(404, "RESTAURANT_NOT_FOUND", "Restaurant not found.");

  const filters = [eq(dishes.restaurantId, restaurantId)];
  if (input.minPrice !== undefined) filters.push(gte(dishes.price, input.minPrice));
  if (input.maxPrice !== undefined) filters.push(lte(dishes.price, input.maxPrice));
  if (input.maxSpiceLevel !== undefined) {
    filters.push(lte(dishes.spiceLevel, input.maxSpiceLevel));
  }
  if (input.jainFriendly !== undefined) {
    filters.push(eq(dishes.jainFriendly, input.jainFriendly));
  }

  const rows = await database
    .select({
      id: dishes.id,
      name: dishes.name,
      price: dishes.price,
      vegType: dishes.vegType,
      jainFriendly: dishes.jainFriendly,
      spiceLevel: dishes.spiceLevel,
      allergens: dishes.allergens,
      allergenDataComplete: dishes.allergenDataComplete,
      prepMinutes: dishes.prepMinutes,
      rating: dishes.rating,
    })
    .from(dishes)
    .where(and(...filters))
    .orderBy(dishes.name, dishes.id);

  const filtered = rows
    .filter((dish) =>
      isDishAllowed(input.diet, input.allergens ?? [], dish),
    )
    .map((dish) => ({
      id: dish.id,
      name: dish.name,
      price: dish.price,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      spiceLevel: dish.spiceLevel,
      allergens: dish.allergens,
      prepMinutes: dish.prepMinutes,
      rating: dish.rating,
    }));
  const start = (input.page - 1) * input.limit;
  return {
    restaurant,
    dishes: filtered.slice(start, start + input.limit),
    total: filtered.length,
    page: input.page,
    limit: input.limit,
  };
}
