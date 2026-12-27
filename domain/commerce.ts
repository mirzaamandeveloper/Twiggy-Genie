import { createHash } from "node:crypto";

export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
export type DishVegType = "veg" | "egg" | "nonveg";
export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface DietaryDish {
  vegType: DishVegType;
  jainFriendly: boolean;
  allergens: string[];
  allergenDataComplete: boolean;
}

export interface GeographicPoint {
  latitude: number;
  longitude: number;
}

export interface EtaEstimate {
  available: boolean;
  approximate: boolean;
  minutes: number | null;
  distanceKm: number | null;
  reason?: "LOCATION_UNAVAILABLE";
}

export const KNOWN_ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
] as const;

const allergenAliases: Record<string, string[]> = {
  dairy: ["dairy", "milk", "milk_product", "milk_products", "lactose"],
  egg: ["egg", "eggs"],
  gluten: ["gluten", "wheat"],
  peanut: ["peanut", "peanuts", "groundnut", "groundnuts", "arachis"],
  shellfish: ["shellfish", "prawn", "prawns", "shrimp", "crustacean"],
  soy: ["soy", "soya", "soybean", "soybeans"],
  tree_nut: ["tree_nut", "tree_nuts", "almond", "cashew", "walnut", "hazelnut"],
};

const aliasToCanonical = new Map<string, string>();
for (const [canonical, aliases] of Object.entries(allergenAliases)) {
  for (const alias of aliases) aliasToCanonical.set(alias, canonical);
}

function normalizeAllergenToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function normalizeAllergens(values: readonly string[]): string[] {
  return [...new Set(
    values.flatMap((value) => {
      const normalized = normalizeAllergenToken(value);
      if (normalized === "nuts") return ["peanut", "tree_nut"];
      return [aliasToCanonical.get(normalized) ?? normalized];
    }),
  )].sort();
}

export function isSupportedAllergen(value: string): boolean {
  return (KNOWN_ALLERGENS as readonly string[]).includes(value);
}

export function isDietAllowed(diet: Diet, dish: DietaryDish): boolean {
  switch (diet) {
    case "veg":
      return dish.vegType === "veg";
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly;
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "nonveg":
      return true;
  }
}

export function areAllergensAllowed(
  restrictions: readonly string[],
  dishAllergens: readonly string[],
  allergenDataComplete: boolean,
): boolean {
  if (restrictions.length === 0) return true;
  if (!allergenDataComplete) return false;

  const normalizedRestrictions = normalizeAllergens(restrictions);
  if (normalizedRestrictions.some((allergen) => !isSupportedAllergen(allergen))) {
    return false;
  }

  const normalizedDishAllergens = normalizeAllergens(dishAllergens);
  if (normalizedDishAllergens.some((allergen) => !isSupportedAllergen(allergen))) {
    return false;
  }

  return !normalizedRestrictions.some((allergen) =>
    normalizedDishAllergens.includes(allergen),
  );
}

export function isDishAllowed(
  diet: Diet | undefined,
  restrictions: readonly string[],
  dish: DietaryDish,
): boolean {
  return (
    (!diet || isDietAllowed(diet, dish)) &&
    areAllergensAllowed(restrictions, dish.allergens, dish.allergenDataComplete)
  );
}

function getMinutesInIndia(date: Date): number | null {
  if (!Number.isFinite(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = Number(parts.find((part) => part.type === "minute")?.value);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  return hour * 60 + minute;
}

function parseOpenHours(openHours: string): [number, number] | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/.exec(
    openHours,
  );
  if (!match) return null;
  const start = Number(match[1]) * 60 + Number(match[2]);
  const end = Number(match[3]) * 60 + Number(match[4]);
  return start === end ? null : [start, end];
}

function getOpenHoursStatus(
  openHours: string,
  now: Date,
): boolean | null {
  const range = parseOpenHours(openHours);
  const currentMinutes = getMinutesInIndia(now);
  if (!range || currentMinutes === null) return null;

  const [start, end] = range;
  return start < end
    ? currentMinutes >= start && currentMinutes < end
    : currentMinutes >= start || currentMinutes < end;
}

export function isWithinOpenHours(openHours: string, now = new Date()): boolean {
  return getOpenHoursStatus(openHours, now) === true;
}

export function getRestaurantAvailability(
  restaurant: { isOpen: boolean; openHours: string },
  now = new Date(),
): boolean | null {
  if (!restaurant.isOpen) return false;
  return getOpenHoursStatus(restaurant.openHours, now);
}

export function isRestaurantOrderable(
  restaurant: { isOpen: boolean; openHours: string },
  now = new Date(),
): boolean {
  return getRestaurantAvailability(restaurant, now) === true;
}

export function calculateEta(
  prepMinutes: number,
  restaurant: GeographicPoint,
  delivery: GeographicPoint | null,
  speedKmh: number,
): EtaEstimate {
  if (!delivery) {
    return {
      available: false,
      approximate: true,
      minutes: null,
      distanceKm: null,
      reason: "LOCATION_UNAVAILABLE",
    };
  }
  if (!Number.isFinite(speedKmh) || speedKmh <= 0) {
    throw new RangeError("Delivery speed must be a positive finite number");
  }

  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(delivery.latitude - restaurant.latitude);
  const longitudeDelta = radians(delivery.longitude - restaurant.longitude);
  const haversine = Math.min(1,
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(restaurant.latitude)) *
      Math.cos(radians(delivery.latitude)) *
      Math.sin(longitudeDelta / 2) ** 2,
  );
  const distanceKm = 6_371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
  const travelMinutes = Math.ceil((distanceKm / speedKmh) * 60);

  return {
    available: true,
    approximate: true,
    minutes: prepMinutes + travelMinutes,
    distanceKm: Math.round(distanceKm * 100) / 100,
  };
}

export function createCartFingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

const orderProgression: readonly OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

export function isValidOrderTransition(
  from: OrderStatus,
  to: OrderStatus,
): boolean {
  if (to === "CANCELLED") return from === "PLACED" || from === "ACCEPTED";
  return orderProgression.indexOf(to) === orderProgression.indexOf(from) + 1;
}

export function scheduledOrderTransitions(
  placedAt: Date,
  estimatedDeliveryMinutes: number | null,
  speedMultiplier: number,
): Array<{ status: Exclude<OrderStatus, "CANCELLED">; at: Date }> {
  if (!Number.isFinite(speedMultiplier) || speedMultiplier <= 0) {
    throw new RangeError("Order simulator speed must be a positive finite number");
  }

  const deliveredMinutes = Math.max(10, estimatedDeliveryMinutes ?? 60);
  const milestones = [
    ["ACCEPTED", 1],
    ["PREPARING", 3],
    ["OUT_FOR_DELIVERY", 5],
    ["DELIVERED", deliveredMinutes],
  ] as const;

  return milestones.map(([status, minutes]) => ({
    status,
    at: new Date(placedAt.getTime() + (minutes * 60_000) / speedMultiplier),
  }));
}

export function deriveOrderStatus(
  placedAt: Date,
  estimatedDeliveryMinutes: number | null,
  now: Date,
  speedMultiplier = 1,
): Exclude<OrderStatus, "CANCELLED"> {
  const due = scheduledOrderTransitions(
    placedAt,
    estimatedDeliveryMinutes,
    speedMultiplier,
  );
  return (
    due.filter(({ at }) => at <= now).at(-1)?.status ?? "PLACED"
  );
}
