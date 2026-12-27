import { loadEnvConfig } from "@next/env";
import { count, inArray, sql } from "drizzle-orm";
import { getDb, closeDatabasePool } from "../db/client";
import {
  dishes,
  restaurants,
  type NewDish,
  type NewRestaurant,
} from "../db/schema";
import dishData from "../data/dishes.json";
import restaurantData from "../data/restaurants.json";
import { type DatabaseTarget } from "../lib/server/env";
import { safeErrorSummary } from "../lib/server/errors";

loadEnvConfig(process.cwd(), true);

function parseTarget(value: string | undefined): DatabaseTarget {
  if (value === "development" || value === "test") return value;
  throw new Error("Specify the explicit seed target: development or test");
}

const target = parseTarget(process.argv[2]);

const restaurantRows: NewRestaurant[] = restaurantData.map((restaurant) => ({
  id: restaurant.id,
  name: restaurant.name,
  city: restaurant.city,
  cuisine: restaurant.cuisine,
  description: restaurant.description,
  lat: restaurant.lat,
  lng: restaurant.lng,
  rating: restaurant.rating,
  openHours: restaurant.open_hours,
  isOpen: restaurant.is_open,
  priceBand: restaurant.price_band,
}));

function parseVegType(value: string): NewDish["vegType"] {
  if (value === "veg" || value === "egg" || value === "nonveg") return value;
  throw new Error("Dataset contains an unsupported dish category");
}

const dishRows: NewDish[] = dishData.map((dish) => ({
  id: dish.id,
  restaurantId: dish.restaurant_id,
  name: dish.name,
  vegType: parseVegType(dish.veg_type),
  jainFriendly: dish.jain_friendly,
  spiceLevel: dish.spice_level,
  allergens: dish.allergens,
  allergenDataComplete:
    Array.isArray(dish.allergens) &&
    dish.allergens.every((allergen) => typeof allergen === "string"),
  price: dish.price,
  prepMinutes: dish.prep_minutes,
  rating: dish.rating,
}));

async function seedDatabase(databaseTarget: DatabaseTarget): Promise<void> {
  const db = getDb(databaseTarget);

  await db.transaction(async (transaction) => {
    for (let offset = 0; offset < restaurantRows.length; offset += 100) {
      const rows = restaurantRows.slice(offset, offset + 100);
      await transaction
        .insert(restaurants)
        .values(rows)
        .onConflictDoUpdate({
          target: restaurants.id,
          set: {
            name: sql`excluded.name`,
            city: sql`excluded.city`,
            cuisine: sql`excluded.cuisine`,
            description: sql`excluded.description`,
            lat: sql`excluded.lat`,
            lng: sql`excluded.lng`,
            rating: sql`excluded.rating`,
            openHours: sql`excluded.open_hours`,
            isOpen: sql`excluded.is_open`,
            priceBand: sql`excluded.price_band`,
            updatedAt: new Date(),
          },
        });
    }

    for (let offset = 0; offset < dishRows.length; offset += 100) {
      const rows = dishRows.slice(offset, offset + 100);
      await transaction
        .insert(dishes)
        .values(rows)
        .onConflictDoUpdate({
          target: dishes.id,
          set: {
            restaurantId: sql`excluded.restaurant_id`,
            name: sql`excluded.name`,
            vegType: sql`excluded.veg_type`,
            jainFriendly: sql`excluded.jain_friendly`,
            spiceLevel: sql`excluded.spice_level`,
            allergens: sql`excluded.allergens`,
            allergenDataComplete: sql`excluded.allergen_data_complete`,
            price: sql`excluded.price`,
            prepMinutes: sql`excluded.prep_minutes`,
            rating: sql`excluded.rating`,
            updatedAt: new Date(),
          },
        });
    }
  });

  const [restaurantCount] = await db
    .select({ count: count() })
    .from(restaurants)
    .where(inArray(restaurants.id, restaurantRows.map(({ id }) => id)));
  const [dishCount] = await db
    .select({ count: count() })
    .from(dishes)
    .where(inArray(dishes.id, dishRows.map(({ id }) => id)));

  if (
    restaurantCount.count !== restaurantRows.length ||
    dishCount.count !== dishRows.length
  ) {
    throw new Error("Seed verification did not match the source dataset");
  }

  console.log(
    `${databaseTarget} seed verified: ${restaurantCount.count} supplied restaurants and ${dishCount.count} supplied dishes.`,
  );
}

async function main(): Promise<void> {
  try {
    await seedDatabase(target);
  } catch (error) {
    console.error(
      `Dataset seeding failed for ${target}: ${safeErrorSummary(error)}.`,
    );
    process.exitCode = 1;
  } finally {
    await closeDatabasePool(target);
  }
}

void main();
