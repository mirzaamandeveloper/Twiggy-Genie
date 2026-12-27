import { readApiError } from "./http";
import type { SessionProfile } from "./session";

export type Diet = SessionProfile["diet"];

export interface ProfileFields {
  fullName: string;
  city: string;
  address: string;
  latitude: string;
  longitude: string;
  diet: Diet;
  allergens: string[];
  defaultBudget: string;
}

export type ProfileFieldErrors = Record<string, string>;

export function normalizeAllergens(values: string[]): string[] {
  return Array.from(
    new Set(
      values
        .map((value) => value.trim().toLowerCase().replace(/\s+/g, "_"))
        .filter((value) => /^[a-z][a-z0-9_-]*$/.test(value)),
    ),
  );
}

export function validateProfileFields(fields: ProfileFields): ProfileFieldErrors {
  const errors: ProfileFieldErrors = {};
  if (fields.fullName.trim().length < 1 || fields.fullName.length > 120) {
    errors.fullName = "Enter your name (up to 120 characters).";
  }
  if (fields.city.trim() && fields.city.trim().length > 120) {
    errors.city = "City must be 120 characters or fewer.";
  }
  if (fields.address.trim() && fields.address.trim().length > 500) {
    errors.address = "Address must be 500 characters or fewer.";
  }

  const hasLatitude = fields.latitude.trim().length > 0;
  const hasLongitude = fields.longitude.trim().length > 0;
  if (hasLatitude !== hasLongitude) {
    if (hasLatitude) {
      errors.longitude = "Enter both latitude and longitude.";
    } else {
      errors.latitude = "Enter both latitude and longitude.";
    }
  } else if (hasLatitude && hasLongitude) {
    const latitude = Number(fields.latitude);
    const longitude = Number(fields.longitude);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      errors.latitude = "Latitude must be between -90 and 90.";
    }
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      errors.longitude = "Longitude must be between -180 and 180.";
    }
  }

  if (!["veg", "jain", "eggetarian", "nonveg"].includes(fields.diet)) {
    errors.diet = "Choose a supported dietary preference.";
  }
  const budget = Number(fields.defaultBudget);
  if (
    fields.defaultBudget.trim() === "" ||
    !Number.isInteger(budget) ||
    budget < 0 ||
    budget > 1_000_000
  ) {
    errors.defaultBudget =
      "Enter a whole budget between 0 and 1,000,000.";
  }
  if (fields.allergens.length > 32) {
    errors.allergens = "Use at most 32 allergens.";
  }
  if (
    fields.allergens.some(
      (value) =>
        value.length > 80 ||
        !/^[a-z][a-z0-9_-]*$/.test(value),
    )
  ) {
    errors.allergens =
      "Allergens must use letters, numbers, underscores or hyphens.";
  }
  return errors;
}

export function fieldsFromProfile(profile: SessionProfile | null): ProfileFields {
  return {
    fullName: profile?.fullName ?? "",
    city: profile?.city ?? "",
    address: profile?.address ?? "",
    latitude: profile?.latitude?.toString() ?? "",
    longitude: profile?.longitude?.toString() ?? "",
    diet: profile?.diet ?? "veg",
    allergens: profile?.allergens ?? [],
    defaultBudget: (profile?.defaultBudget ?? 500).toString(),
  };
}

export function isProfileComplete(profile: SessionProfile | null): boolean {
  if (!profile) return false;
  if (!profile.fullName.trim()) return false;
  if (!["veg", "jain", "eggetarian", "nonveg"].includes(profile.diet)) {
    return false;
  }
  if (
    !Number.isInteger(profile.defaultBudget) ||
    profile.defaultBudget < 0 ||
    profile.defaultBudget > 1_000_000
  ) {
    return false;
  }
  if (
    (profile.latitude === null) !== (profile.longitude === null)
  ) {
    return false;
  }
  return true;
}

export async function fetchProfile(): Promise<
  | { ok: true; profile: SessionProfile }
  | { ok: false; status: number; error: string }
> {
  try {
    const response = await fetch("/api/profile", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: await readApiError(response),
      };
    }
    const payload = (await response.json()) as { profile: SessionProfile };
    return { ok: true, profile: payload.profile };
  } catch {
    return {
      ok: false,
      status: 0,
      error: "The network request failed. Please check your connection.",
    };
  }
}

export async function updateProfile(
  body: Record<string, unknown>,
): Promise<
  | { ok: true; profile: SessionProfile }
  | { ok: false; error: string }
> {
  try {
    const response = await fetch("/api/profile", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      return { ok: false, error: await readApiError(response) };
    }
    const payload = (await response.json()) as { profile: SessionProfile };
    return { ok: true, profile: payload.profile };
  } catch {
    return {
      ok: false,
      error: "The network request failed. Please check your connection.",
    };
  }
}
