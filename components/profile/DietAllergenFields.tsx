"use client";

import type { Diet } from "../../lib/client/profile";

export function DietAllergenFields({
  diet,
  allergens,
  allergenText,
  onDietChange,
  onAllergenTextChange,
  allergenError,
}: {
  diet: Diet;
  allergens: string[];
  allergenText: string;
  onDietChange: (diet: Diet) => void;
  onAllergenTextChange: (text: string) => void;
  allergenError?: string;
}) {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <div>
        <label
          htmlFor="profile-diet"
          className="text-sm font-bold text-stone-800"
        >
          Dietary preference
        </label>
        <select
          id="profile-diet"
          value={diet}
          onChange={(event) => onDietChange(event.target.value as Diet)}
          className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
        >
          <option value="veg">Vegetarian</option>
          <option value="jain">Jain</option>
          <option value="eggetarian">Eggetarian</option>
          <option value="nonveg">Non-vegetarian</option>
        </select>
      </div>
      <div>
        <label
          htmlFor="profile-allergens"
          className="text-sm font-bold text-stone-800"
        >
          Allergens <span className="font-normal text-stone-400">(optional)</span>
        </label>
        <input
          id="profile-allergens"
          value={allergenText}
          onChange={(event) => onAllergenTextChange(event.target.value)}
          placeholder="peanut, dairy"
          className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
          aria-invalid={Boolean(allergenError)}
          aria-describedby={allergenError ? "profile-allergens-error" : undefined}
        />
        {allergenError && (
          <p
            id="profile-allergens-error"
            className="mt-2 text-xs font-semibold text-red-700"
          >
            {allergenError}
          </p>
        )}
        {allergens.length > 0 && (
          <p className="mt-2 text-xs text-stone-500">
            Saved: {allergens.join(", ")}
          </p>
        )}
      </div>
    </div>
  );
}
