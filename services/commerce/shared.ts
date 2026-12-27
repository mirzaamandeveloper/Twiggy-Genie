import { eq } from "drizzle-orm";
import { ApiError } from "../../lib/server/api-error";
import { isDishAllowed, isRestaurantOrderable, type DietaryDish } from "../../domain/commerce";
import { userAllergens, userDietaryPreferences, userProfiles } from "../../db/schema";
import type { Database, DatabaseTransaction } from "../../db/client";
import type { UserProfileView } from "../profile";

type CommerceExecutor = Database | DatabaseTransaction;

export interface CommerceDish extends DietaryDish {
  id: string;
  restaurantId: string;
  name: string;
  price: number;
  prepMinutes: number;
}

export interface CommerceRestaurant {
  id: string;
  name: string;
  isOpen: boolean;
  openHours: string;
  lat: number;
  lng: number;
}

export function assertDishAllowedForUser(
  dish: CommerceDish,
  profile: UserProfileView,
): void {
  if (!isDishAllowed(profile.diet, profile.allergens, dish)) {
    throw new ApiError(
      422,
      "DIETARY_RESTRICTION",
      "This dish does not meet the saved dietary and allergen restrictions.",
    );
  }
}

export function assertRestaurantCanAcceptOrders(
  restaurant: CommerceRestaurant,
  now: Date,
): void {
  if (!isRestaurantOrderable(restaurant, now)) {
    throw new ApiError(
      409,
      "RESTAURANT_CLOSED",
      "This restaurant is not accepting orders at the current time in India.",
    );
  }
}

export function requireProfile(
  profile: UserProfileView | null,
): UserProfileView {
  if (!profile) {
    throw new ApiError(404, "PROFILE_NOT_FOUND", "Complete your profile before ordering.");
  }
  return profile;
}

export async function loadCommerceProfile(
  userId: string,
  executor: CommerceExecutor,
): Promise<UserProfileView | null> {
  const [profile] = await executor
    .select({
      fullName: userProfiles.fullName,
      city: userProfiles.city,
      address: userProfiles.address,
      latitude: userProfiles.latitude,
      longitude: userProfiles.longitude,
      defaultBudget: userProfiles.defaultBudget,
    })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId))
    .limit(1);
  if (!profile) return null;

  const [preference] = await executor
    .select({ diet: userDietaryPreferences.diet })
    .from(userDietaryPreferences)
    .where(eq(userDietaryPreferences.userId, userId))
    .limit(1);
  const allergens = await executor
    .select({ allergen: userAllergens.allergen })
    .from(userAllergens)
    .where(eq(userAllergens.userId, userId));

  return {
    ...profile,
    diet: preference?.diet ?? "veg",
    allergens: allergens.map(({ allergen }) => allergen),
  };
}

export function requireDeliveryDetails(profile: UserProfileView): {
  contactName: string;
  address: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
} {
  if (!profile.address || !profile.city) {
    throw new ApiError(
      422,
      "DELIVERY_ADDRESS_REQUIRED",
      "Add a delivery address and city to your profile before previewing an order.",
    );
  }
  return {
    contactName: profile.fullName,
    address: profile.address,
    city: profile.city,
    latitude: profile.latitude,
    longitude: profile.longitude,
  };
}
