import { describe, expect, it } from "vitest";
import dishes from "../data/dishes.json";
import intents from "../data/intents.json";
import restaurants from "../data/restaurants.json";

describe("supplied dataset integrity", () => {
  it("preserves the canonical record counts and ID ranges", () => {
    expect(restaurants).toHaveLength(120);
    expect(restaurants[0].id).toBe("R001");
    expect(restaurants.at(-1)?.id).toBe("R120");
    expect(dishes).toHaveLength(3000);
    expect(dishes[0].id).toBe("D0001");
    expect(dishes.at(-1)?.id).toBe("D3000");
    expect(intents).toHaveLength(40);
  });

  it("keeps every dish linked to a unique restaurant and preserves source fields", () => {
    const restaurantIds = new Set(restaurants.map(({ id }) => id));
    const dishIds = new Set(dishes.map(({ id }) => id));

    expect(restaurantIds.size).toBe(restaurants.length);
    expect(dishIds.size).toBe(dishes.length);
    expect(dishes.every(({ restaurant_id }) => restaurantIds.has(restaurant_id))).toBe(
      true,
    );
    expect(Object.keys(restaurants[0]).sort()).toEqual(
      [
        "id",
        "name",
        "city",
        "cuisine",
        "description",
        "lat",
        "lng",
        "rating",
        "open_hours",
        "is_open",
        "price_band",
      ].sort(),
    );
    expect(Object.keys(dishes[0]).sort()).toEqual(
      [
        "id",
        "restaurant_id",
        "name",
        "veg_type",
        "jain_friendly",
        "spice_level",
        "allergens",
        "price",
        "prep_minutes",
        "rating",
      ].sort(),
    );
    expect(dishes.every(({ spice_level }) => spice_level >= 0 && spice_level <= 5)).toBe(
      true,
    );
    expect(dishes.every(({ allergens }) => Array.isArray(allergens))).toBe(true);
    expect(dishes.every(({ id }) => /^D\d{4}$/.test(id))).toBe(true);
    expect(restaurants.every(({ id }) => /^R\d{3}$/.test(id))).toBe(true);
    expect(
      restaurants.every(
        ({ id }) => dishes.filter((dish) => dish.restaurant_id === id).length === 25,
      ),
    ).toBe(true);
  });
});
