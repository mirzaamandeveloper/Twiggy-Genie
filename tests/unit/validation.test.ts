import { describe, expect, it } from "vitest";
import {
  evaluationTokenSchema,
  profileUpdateSchema,
  registrationSchema,
} from "../../lib/server/validation";

describe("P1 request validation", () => {
  it("accepts every supported evaluation diet and normalizes allergens", () => {
    for (const diet of ["veg", "jain", "eggetarian", "nonveg"]) {
      const parsed = evaluationTokenSchema.safeParse({
        diet,
        allergens: ["Tree Nut", "peanut"],
        city: "Hyderabad",
        budget: 500,
      });

      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.allergens).toEqual(["tree_nut", "peanut"]);
      }
    }
  });

  it("rejects unsupported diets, negative budgets, duplicate allergens, and partial coordinates", () => {
    expect(
      evaluationTokenSchema.safeParse({
        diet: "vegan",
        allergens: [],
        city: "Hyderabad",
        budget: 500,
      }).success,
    ).toBe(false);
    expect(
      evaluationTokenSchema.safeParse({
        diet: "veg",
        allergens: [],
        city: "Hyderabad",
        budget: -1,
      }).success,
    ).toBe(false);
    expect(
      evaluationTokenSchema.safeParse({
        diet: "veg",
        allergens: ["Peanut", "peanut"],
        city: "Hyderabad",
        budget: 500,
      }).success,
    ).toBe(false);
    expect(
      profileUpdateSchema.safeParse({ latitude: 17.4 }).success,
    ).toBe(false);
  });

  it("requires a strong password and rejects unknown registration fields", () => {
    const input = {
      fullName: "Test User",
      email: "test@example.test",
      password: "short",
      userId: "attacker-selected-id",
    };

    expect(registrationSchema.safeParse(input).success).toBe(false);
  });
});
