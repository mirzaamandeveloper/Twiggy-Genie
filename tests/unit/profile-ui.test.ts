import { afterEach, describe, expect, it, vi } from "vitest";

import {
  fieldsFromProfile,
  fetchProfile,
  isProfileComplete,
  normalizeAllergens,
  updateProfile,
  validateProfileFields,
  type ProfileFields,
} from "../../lib/client/profile";
import type { SessionProfile } from "../../lib/client/session";

const completeProfile: SessionProfile = {
  fullName: "Twiggy User",
  city: "Bengaluru",
  address: "Test address",
  latitude: 12.9716,
  longitude: 77.5946,
  diet: "veg",
  allergens: ["peanut"],
  defaultBudget: 500,
};

const completeFields: ProfileFields = {
  fullName: "Twiggy User",
  city: "Bengaluru",
  address: "Test address",
  latitude: "12.9716",
  longitude: "77.5946",
  diet: "veg",
  allergens: ["peanut"],
  defaultBudget: "500",
};

describe("profile UI validation", () => {
  it("validates required name and optional delivery fields", () => {
    expect(
      validateProfileFields({
        ...completeFields,
        fullName: "",
      }),
    ).toMatchObject({
      fullName: "Enter your name (up to 120 characters).",
    });
    expect(validateProfileFields(completeFields)).toEqual({});
  });

  it("normalizes allergens and rejects unsupported values", () => {
    expect(
      normalizeAllergens([" Peanut ", "PEANUT", "milk products", "gluten"]),
    ).toEqual(["peanut", "milk_products", "gluten"]);
    expect(
      validateProfileFields({
        ...completeFields,
        allergens: ["../unsafe"],
      }),
    ).toMatchObject({
      allergens:
        "Allergens must use letters, numbers, underscores or hyphens.",
    });
  });

  it("requires latitude and longitude to be supplied together", () => {
    expect(
      validateProfileFields({
        ...completeFields,
        latitude: "12.9716",
        longitude: "",
      }),
    ).toMatchObject({
      longitude: "Enter both latitude and longitude.",
    });
  });

  it("validates coordinate and budget ranges", () => {
    expect(
      validateProfileFields({
        ...completeFields,
        latitude: "91",
        longitude: "-181",
        defaultBudget: "1000001",
      }),
    ).toMatchObject({
      latitude: "Latitude must be between -90 and 90.",
      longitude: "Longitude must be between -180 and 180.",
      defaultBudget:
        "Enter a whole budget between 0 and 1,000,000.",
    });
  });

  it("rejects unsupported diet values", () => {
    expect(
      validateProfileFields({
        ...completeFields,
        diet: "unknown" as ProfileFields["diet"],
      }),
    ).toMatchObject({
      diet: "Choose a supported dietary preference.",
    });
  });

  it("defines profile completion without making coordinates or address mandatory", () => {
    expect(isProfileComplete(completeProfile)).toBe(true);
    expect(
      isProfileComplete({
        ...completeProfile,
        city: null,
        address: null,
        latitude: null,
        longitude: null,
      }),
    ).toBe(true);
    expect(isProfileComplete({ ...completeProfile, fullName: "" })).toBe(
      false,
    );
  });

  it("treats a coordinate pair mismatch as incomplete", () => {
    expect(
      isProfileComplete({
        ...completeProfile,
        latitude: 12.9716,
        longitude: null,
      }),
    ).toBe(false);
  });

  it("maps a profile response into form fields", () => {
    expect(fieldsFromProfile(completeProfile)).toEqual(completeFields);
  });
});

describe("profile UI API behavior", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads the authenticated profile response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ profile: completeProfile }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    await expect(fetchProfile()).resolves.toEqual({
      ok: true,
      profile: completeProfile,
    });
  });

  it("returns safe profile update errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { code: "INVALID_REQUEST", message: "Profile is invalid." },
          }),
          { status: 400, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    await expect(updateProfile({ fullName: "" })).resolves.toMatchObject({
      ok: false,
      error: "Profile is invalid.",
    });
  });

  it("returns the updated profile after a successful PATCH", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            profile: { ...completeProfile, fullName: "Updated User" },
          }),
          { status: 200, headers: { "content-type": "application/json" },
        }),
      ),
    );
    await expect(updateProfile({ fullName: "Updated User" })).resolves.toMatchObject({
      ok: true,
      profile: { fullName: "Updated User" },
    });
  });

  it("returns safe network errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("network unavailable")),
    );
    await expect(fetchProfile()).resolves.toMatchObject({
      ok: false,
      status: 0,
    });
  });
});
