import { describe, expect, it } from "vitest";
import {
  areAllergensAllowed,
  calculateEta,
  deriveOrderStatus,
  getRestaurantAvailability,
  isDietAllowed,
  isRestaurantOrderable,
  isValidOrderTransition,
  isWithinOpenHours,
  normalizeAllergens,
} from "../../domain/commerce";
import {
  parseMenuFilterQuery,
  parseRestaurantSearchQuery,
} from "../../lib/server/commerce-validation";

describe("commerce domain rules", () => {
  it("applies all supported diets without allowing egg for vegetarian users", () => {
    expect(
      isDietAllowed("veg", {
        vegType: "veg",
        jainFriendly: false,
        allergens: [],
        allergenDataComplete: true,
      }),
    ).toBe(true);
    expect(
      isDietAllowed("veg", {
        vegType: "egg",
        jainFriendly: true,
        allergens: [],
        allergenDataComplete: true,
      }),
    ).toBe(false);
    expect(
      isDietAllowed("jain", {
        vegType: "veg",
        jainFriendly: false,
        allergens: [],
        allergenDataComplete: true,
      }),
    ).toBe(false);
    expect(
      isDietAllowed("eggetarian", {
        vegType: "egg",
        jainFriendly: false,
        allergens: [],
        allergenDataComplete: true,
      }),
    ).toBe(true);
    expect(
      isDietAllowed("nonveg", {
        vegType: "nonveg",
        jainFriendly: false,
        allergens: [],
        allergenDataComplete: true,
      }),
    ).toBe(true);
  });

  it("normalizes allergen synonyms and blocks unknown or incomplete data", () => {
    expect(normalizeAllergens(["Peanuts", "tree nuts", "Milk"])).toEqual([
      "dairy",
      "peanut",
      "tree_nut",
    ]);
    expect(areAllergensAllowed(["peanut"], ["groundnut"], true)).toBe(false);
    expect(areAllergensAllowed(["peanut"], [], false)).toBe(false);
    expect(areAllergensAllowed(["lupin"], [], true)).toBe(false);
    expect(areAllergensAllowed([], [], false)).toBe(true);
  });

  it("handles standard and overnight restaurant hours in India time", () => {
    const atTenThirtyIst = new Date("2025-01-01T05:00:00.000Z");
    const atElevenPmIst = new Date("2025-01-01T17:30:00.000Z");
    const atOneAmIst = new Date("2025-01-01T19:30:00.000Z");

    expect(isWithinOpenHours("10:00-23:00", atTenThirtyIst)).toBe(true);
    expect(isWithinOpenHours("10:00-23:00", atElevenPmIst)).toBe(false);
    expect(isWithinOpenHours("18:00-02:00", atOneAmIst)).toBe(true);
    expect(
      isRestaurantOrderable(
        { isOpen: false, openHours: "10:00-23:00" },
        atTenThirtyIst,
      ),
    ).toBe(false);
    expect(isWithinOpenHours("not-hours", atTenThirtyIst)).toBe(false);
  });

  it("reports open, closed, overnight, and unavailable status in India time", () => {
    const atTenIst = new Date("2025-01-01T04:30:00.000Z");
    const atElevenIst = new Date("2025-01-01T05:30:00.000Z");
    const atOneAmIst = new Date("2025-01-01T19:30:00.000Z");

    expect(
      getRestaurantAvailability(
        { isOpen: true, openHours: "10:00-11:00" },
        atTenIst,
      ),
    ).toBe(true);
    expect(
      getRestaurantAvailability(
        { isOpen: true, openHours: "10:00-11:00" },
        atElevenIst,
      ),
    ).toBe(false);
    expect(
      getRestaurantAvailability(
        { isOpen: true, openHours: "18:00-02:00" },
        atOneAmIst,
      ),
    ).toBe(true);
    expect(
      getRestaurantAvailability(
        { isOpen: false, openHours: "invalid" },
        atTenIst,
      ),
    ).toBe(false);
    expect(
      getRestaurantAvailability(
        { isOpen: true, openHours: "invalid" },
        atTenIst,
      ),
    ).toBeNull();
    expect(
      getRestaurantAvailability(
        { isOpen: true, openHours: "10:00-11:00" },
        new Date(Number.NaN),
      ),
    ).toBeNull();
  });

  it("calculates Haversine ETA and makes missing location explicit", () => {
    const samePoint = { latitude: 17.385, longitude: 78.4867 };
    expect(calculateEta(12, samePoint, samePoint, 25)).toMatchObject({
      available: true,
      minutes: 12,
      distanceKm: 0,
    });
    expect(calculateEta(12, samePoint, null, 25)).toMatchObject({
      available: false,
      approximate: true,
      minutes: null,
      reason: "LOCATION_UNAVAILABLE",
    });
  });

  it("enforces the lifecycle, cancellation cutoff, and deterministic simulation schedule", () => {
    expect(isValidOrderTransition("PLACED", "ACCEPTED")).toBe(true);
    expect(isValidOrderTransition("PLACED", "PREPARING")).toBe(false);
    expect(isValidOrderTransition("ACCEPTED", "CANCELLED")).toBe(true);
    expect(isValidOrderTransition("PREPARING", "CANCELLED")).toBe(false);
    expect(isValidOrderTransition("OUT_FOR_DELIVERY", "DELIVERED")).toBe(true);

    const placedAt = new Date("2025-01-01T00:00:00.000Z");
    expect(
      deriveOrderStatus(placedAt, 30, new Date(placedAt.getTime() + 60_000)),
    ).toBe("ACCEPTED");
    expect(
      deriveOrderStatus(placedAt, 30, new Date(placedAt.getTime() + 20 * 60_000)),
    ).toBe("OUT_FOR_DELIVERY");
    expect(
      deriveOrderStatus(placedAt, 30, new Date(placedAt.getTime() + 30 * 60_000), 2),
    ).toBe("DELIVERED");
  });
});

describe("commerce request validation", () => {
  it("parses search filters and requires location for ETA filtering", () => {
    expect(
      parseRestaurantSearchQuery(
        new URLSearchParams(
          "city=Hyderabad&diet=jain&allergens=peanut&maxEtaMinutes=30&latitude=17.4&longitude=78.5",
        ),
      ),
    ).toMatchObject({
      city: "Hyderabad",
      diet: "jain",
      allergens: ["peanut"],
      maxEtaMinutes: 30,
      page: 1,
      limit: 20,
    });

    expect(() =>
      parseRestaurantSearchQuery(new URLSearchParams("maxEtaMinutes=30")),
    ).toThrow();
    expect(() =>
      parseRestaurantSearchQuery(new URLSearchParams("unrecognized=true")),
    ).toThrow();
  });

  it("rejects reversed menu prices and unsupported dietary values", () => {
    expect(() =>
      parseMenuFilterQuery(new URLSearchParams("minPrice=300&maxPrice=100")),
    ).toThrow();
    expect(() =>
      parseMenuFilterQuery(new URLSearchParams("diet=vegan")),
    ).toThrow();
  });
});
