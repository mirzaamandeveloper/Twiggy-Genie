import { eq } from "drizzle-orm";
import { getDb, type Database } from "../db/client";
import {
  userAllergens,
  userDietaryPreferences,
  userProfiles,
} from "../db/schema";
import type { ProfileUpdateInput } from "../lib/server/validation";

export interface UserProfileView {
  fullName: string;
  city: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  defaultBudget: number;
}

export async function getUserProfile(
  userId: string,
  database: Database = getDb(),
): Promise<UserProfileView | null> {
  const [[profile], [preference], allergens] = await Promise.all([
    database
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
      .limit(1),
    database
      .select({ diet: userDietaryPreferences.diet })
      .from(userDietaryPreferences)
      .where(eq(userDietaryPreferences.userId, userId))
      .limit(1),
    database
      .select({ allergen: userAllergens.allergen })
      .from(userAllergens)
      .where(eq(userAllergens.userId, userId)),
  ]);

  if (!profile) return null;

  return {
    ...profile,
    diet: preference?.diet ?? "veg",
    allergens: allergens.map(({ allergen }) => allergen),
  };
}

export async function updateUserProfile(
  userId: string,
  input: ProfileUpdateInput,
  database: Database = getDb(),
): Promise<UserProfileView | null> {
  await database.transaction(async (transaction) => {
    const [existing] = await transaction
      .select({ id: userProfiles.id })
      .from(userProfiles)
      .where(eq(userProfiles.userId, userId))
      .limit(1);

    if (!existing) {
      await transaction.insert(userProfiles).values({
        userId,
        fullName: input.fullName ?? "Twiggy User",
        city: input.city,
        address: input.address,
        latitude: input.latitude,
        longitude: input.longitude,
        defaultBudget: input.defaultBudget ?? 500,
      });
    } else {
      const profileChanges = {
        ...(input.fullName !== undefined && { fullName: input.fullName }),
        ...(input.city !== undefined && { city: input.city }),
        ...(input.address !== undefined && { address: input.address }),
        ...(input.latitude !== undefined && { latitude: input.latitude }),
        ...(input.longitude !== undefined && { longitude: input.longitude }),
        ...(input.defaultBudget !== undefined && {
          defaultBudget: input.defaultBudget,
        }),
        updatedAt: new Date(),
      };
      await transaction
        .update(userProfiles)
        .set(profileChanges)
        .where(eq(userProfiles.userId, userId));
    }

    if (input.diet !== undefined) {
      await transaction
        .insert(userDietaryPreferences)
        .values({ userId, diet: input.diet })
        .onConflictDoUpdate({
          target: userDietaryPreferences.userId,
          set: { diet: input.diet, updatedAt: new Date() },
        });
    }

    if (input.allergens !== undefined) {
      await transaction
        .delete(userAllergens)
        .where(eq(userAllergens.userId, userId));
      if (input.allergens.length > 0) {
        await transaction.insert(userAllergens).values(
          input.allergens.map((allergen) => ({ userId, allergen })),
        );
      }
    }
  });

  return getUserProfile(userId, database);
}
