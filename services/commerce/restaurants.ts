import { and, eq, gte, lte, sql } from "drizzle-orm";
import {
  calculateEta,
  getRestaurantAvailability,
  isRestaurantOrderable,
  normalizeAllergens,
  isSupportedAllergen,
} from "../../domain/commerce";
import { getDb, type Database } from "../../db/client";
import { dishes, restaurants } from "../../db/schema";
import { getDeliverySpeedKmh } from "../../lib/server/commerce-config";
import type { RestaurantSearchInput } from "../../lib/server/commerce-validation";

const supportedAllergenArray = sql`ARRAY['dairy','egg','gluten','peanut','shellfish','soy','tree_nut']::text[]`;

function dishFilters(input: RestaurantSearchInput) {
  const filters = [];

  if (input.diet === "veg") filters.push(eq(dishes.vegType, "veg"));
  if (input.diet === "jain") {
    filters.push(eq(dishes.vegType, "veg"), eq(dishes.jainFriendly, true));
  }
  if (input.diet === "eggetarian") {
    filters.push(sql`${dishes.vegType} IN ('veg', 'egg')`);
  }

  if (input.allergens && input.allergens.length > 0) {
    const allergens = normalizeAllergens(input.allergens);
    if (allergens.some((allergen) => !isSupportedAllergen(allergen))) {
      filters.push(sql`false`);
    } else {
      const requestedAllergens = sql`ARRAY[${sql.join(
        allergens.map((allergen) => sql`${allergen}`),
        sql`, `,
      )}]::text[]`;
      filters.push(
        eq(dishes.allergenDataComplete, true),
        sql`${dishes.allergens} <@ ${supportedAllergenArray}`,
        sql`NOT (${dishes.allergens} && ${requestedAllergens})`,
      );
    }
  }
  if (input.maxBudget !== undefined) {
    filters.push(lte(dishes.price, input.maxBudget));
  }
  return filters;
}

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
  estimatedDelivery: ReturnType<typeof calculateEta>;
}

export async function searchRestaurants(
  input: RestaurantSearchInput,
  database: Database = getDb(),
  now = new Date(),
): Promise<{ restaurants: RestaurantSearchResult[]; total: number; page: number; limit: number }> {
  const whereFilters = [];
  if (input.city) {
    whereFilters.push(
      sql`lower(${restaurants.city}) = lower(${input.city})`,
    );
  }
  if (input.cuisine) {
    whereFilters.push(
      sql`lower(${restaurants.cuisine}) = lower(${input.cuisine})`,
    );
  }
  if (input.minRating !== undefined) {
    whereFilters.push(gte(restaurants.rating, input.minRating));
  }
  if (input.priceBand !== undefined) {
    whereFilters.push(eq(restaurants.priceBand, input.priceBand));
  }

  const rows = await database
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      cuisine: restaurants.cuisine,
      rating: restaurants.rating,
      priceBand: restaurants.priceBand,
      isOpen: restaurants.isOpen,
      openHours: restaurants.openHours,
      lat: restaurants.lat,
      lng: restaurants.lng,
      lowestMatchingDishPrice: sql<number>`min(${dishes.price})`,
      minPrepMinutes: sql<number>`min(${dishes.prepMinutes})`,
    })
    .from(restaurants)
    .innerJoin(dishes, eq(dishes.restaurantId, restaurants.id))
    .where(and(...whereFilters, ...dishFilters(input)))
    .groupBy(
      restaurants.id,
      restaurants.name,
      restaurants.city,
      restaurants.cuisine,
      restaurants.rating,
      restaurants.priceBand,
      restaurants.isOpen,
      restaurants.openHours,
      restaurants.lat,
      restaurants.lng,
    )
    .orderBy(sql`${restaurants.rating} DESC`, restaurants.name);

  const delivery =
    input.latitude === undefined || input.longitude === undefined
      ? null
      : { latitude: input.latitude, longitude: input.longitude };
  const speed = getDeliverySpeedKmh();
  const filtered = rows.flatMap((row) => {
    const openNow = isRestaurantOrderable(
      { isOpen: row.isOpen, openHours: row.openHours },
      now,
    );
    if (input.open !== undefined && input.open !== openNow) return [];

    const estimatedDelivery = calculateEta(
      row.minPrepMinutes,
      { latitude: row.lat, longitude: row.lng },
      delivery,
      speed,
    );
    if (
      input.maxEtaMinutes !== undefined &&
      (estimatedDelivery.minutes === null ||
        estimatedDelivery.minutes > input.maxEtaMinutes)
    ) {
      return [];
    }

    return [
      {
        id: row.id,
        name: row.name,
        city: row.city,
        cuisine: row.cuisine,
        rating: row.rating,
        priceBand: row.priceBand,
        openNow: getRestaurantAvailability(
          { isOpen: row.isOpen, openHours: row.openHours },
          now,
        ),
        openHours: row.openHours,
        lowestMatchingDishPrice: row.lowestMatchingDishPrice,
        estimatedDelivery,
      },
    ];
  });

  const start = (input.page - 1) * input.limit;
  return {
    restaurants: filtered.slice(start, start + input.limit),
    total: filtered.length,
    page: input.page,
    limit: input.limit,
  };
}

export async function getRestaurant(
  id: string,
  database: Database = getDb(),
  now = new Date(),
): Promise<{
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  priceBand: number;
  openHours: string;
  openNow: boolean | null;
} | null> {
  const [restaurant] = await database
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      cuisine: restaurants.cuisine,
      rating: restaurants.rating,
      priceBand: restaurants.priceBand,
      isOpen: restaurants.isOpen,
      openHours: restaurants.openHours,
    })
    .from(restaurants)
    .where(eq(restaurants.id, id))
    .limit(1);

  if (!restaurant) return null;
  const { isOpen, ...publicFields } = restaurant;
  return {
    ...publicFields,
    openNow: getRestaurantAvailability(
      { isOpen, openHours: restaurant.openHours },
      now,
    ),
  };
}
