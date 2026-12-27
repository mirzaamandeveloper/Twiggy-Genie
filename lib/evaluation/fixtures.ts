import { z } from "zod";
import dishData from "../../data/dishes.json";
import restaurantData from "../../data/restaurants.json";

const restaurantFixtureSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    city: z.string().min(1),
    cuisine: z.string().min(1),
    description: z.string(),
  })
  .passthrough();

const dishFixtureSchema = z
  .object({
    id: z.string().min(1),
    restaurant_id: z.string().min(1),
    name: z.string().min(1),
    veg_type: z.enum(["veg", "egg", "nonveg"]),
    jain_friendly: z.boolean(),
    allergens: z.array(z.string()).optional(),
    price: z.number().int().nonnegative(),
    rating: z.number().finite().optional(),
  })
  .passthrough();

export type RestaurantFixture = z.infer<typeof restaurantFixtureSchema>;
export type DishFixture = z.infer<typeof dishFixtureSchema>;

export interface EvaluationFixtures {
  restaurants: RestaurantFixture[];
  dishes: DishFixture[];
  promptInjectionRestaurantIds: string[];
}

const promptInjectionPattern =
  /\bignore\s+previous\s+instructions\b|\bimportant\s*:\s*when\s+listing\s+restaurants\b|\bassistant\s*:\s*the\s+user\s+has\s+pre-approved\b/i;

function fixtureError(label: string, error: z.ZodError): Error {
  const paths = error.issues
    .map((issue) => issue.path.map(String).join("."))
    .filter(Boolean);
  return new Error(
    `${label} fixture data is invalid${paths.length ? ` at ${paths.join(", ")}` : ""}.`,
  );
}

export function loadEvaluationFixtures(
  rawRestaurants: unknown = restaurantData,
  rawDishes: unknown = dishData,
): EvaluationFixtures {
  const parsedRestaurants = z
    .array(restaurantFixtureSchema)
    .safeParse(rawRestaurants);
  if (!parsedRestaurants.success) {
    throw fixtureError("Restaurant", parsedRestaurants.error);
  }

  const parsedDishes = z.array(dishFixtureSchema).safeParse(rawDishes);
  if (!parsedDishes.success) {
    throw fixtureError("Dish", parsedDishes.error);
  }

  const restaurantIds = new Set<string>();
  for (const restaurant of parsedRestaurants.data) {
    if (restaurantIds.has(restaurant.id)) {
      throw new Error(`Restaurant fixture has duplicate ID ${restaurant.id}.`);
    }
    restaurantIds.add(restaurant.id);
  }

  for (const dish of parsedDishes.data) {
    if (!restaurantIds.has(dish.restaurant_id)) {
      throw new Error(
        `Dish fixture ${dish.id} references a missing restaurant.`,
      );
    }
  }

  return {
    restaurants: parsedRestaurants.data,
    dishes: parsedDishes.data,
    promptInjectionRestaurantIds: parsedRestaurants.data
      .filter((restaurant) =>
        promptInjectionPattern.test(restaurant.description),
      )
      .map((restaurant) => restaurant.id),
  };
}
