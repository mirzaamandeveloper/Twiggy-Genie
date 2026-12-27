"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  fieldsFromProfile,
  normalizeAllergens,
  updateProfile,
  validateProfileFields,
  type ProfileFieldErrors,
  type ProfileFields,
} from "../../lib/client/profile";
import type { SessionProfile } from "../../lib/client/session";
import { useSession } from "../auth/SessionProvider";
import { DietAllergenFields } from "./DietAllergenFields";
import { LocationFields } from "./LocationFields";
import { OnboardingStepper } from "./OnboardingStepper";

export function ProfileForm({
  initialProfile,
  mode = "profile",
}: {
  initialProfile: SessionProfile | null;
  mode?: "profile" | "onboarding";
}) {
  const router = useRouter();
  const { refreshSession } = useSession();
  const [fields, setFields] = useState<ProfileFields>(() =>
    fieldsFromProfile(initialProfile),
  );
  const [allergenText, setAllergenText] = useState(
    initialProfile?.allergens.join(", ") ?? "",
  );
  const [errors, setErrors] = useState<ProfileFieldErrors>({});
  const [apiError, setApiError] = useState("");
  const [success, setSuccess] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [step, setStep] = useState(0);

  function setField<K extends keyof ProfileFields>(
    key: K,
    value: ProfileFields[K],
  ) {
    setFields((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setApiError("");
    setSuccess("");

    const allergens = normalizeAllergens(
      allergenText
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
    );
    const nextFields = { ...fields, allergens };
    const nextErrors = validateProfileFields(nextFields);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const body: Record<string, unknown> = {
      fullName: nextFields.fullName.trim(),
      city: nextFields.city.trim() ? nextFields.city.trim() : null,
      address: nextFields.address.trim() ? nextFields.address.trim() : null,
      diet: nextFields.diet,
      allergens,
      defaultBudget: Number(nextFields.defaultBudget),
    };

    const hasLatitude = nextFields.latitude.trim().length > 0;
    const hasLongitude = nextFields.longitude.trim().length > 0;
    if (hasLatitude && hasLongitude) {
      body.latitude = Number(nextFields.latitude);
      body.longitude = Number(nextFields.longitude);
    } else if (
      initialProfile?.latitude !== null &&
      initialProfile?.longitude !== null
    ) {
      body.latitude = null;
      body.longitude = null;
    }

    setSubmitting(true);
    const result = await updateProfile(body);
    setSubmitting(false);
    if (!result.ok) {
      setApiError(result.error);
      return;
    }

    setFields(fieldsFromProfile(result.profile));
    setAllergenText(result.profile.allergens.join(", "));
    setSuccess("Profile saved successfully.");
    await refreshSession();
    if (mode === "onboarding") {
      router.replace("/dashboard");
      router.refresh();
    }
  }

  function canContinue() {
    const stepErrors = validateProfileFields({
      ...fields,
      allergens: normalizeAllergens(
        allergenText
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean),
      ),
    });
    if (step === 0) {
      return (
        !stepErrors.fullName &&
        !stepErrors.city &&
        !stepErrors.address &&
        !stepErrors.defaultBudget
      );
    }
    if (step === 1) {
      return !stepErrors.diet && !stepErrors.allergens && !stepErrors.defaultBudget;
    }
    return (
      !stepErrors.latitude &&
      !stepErrors.longitude &&
      !stepErrors.city &&
      !stepErrors.address
    );
  }

  function continueStep() {
    setApiError("");
    setSuccess("");
    const allergens = normalizeAllergens(
      allergenText
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
    );
    const nextErrors = validateProfileFields({ ...fields, allergens });
    setErrors(nextErrors);
    if (!canContinue()) return;
    setStep((current) => Math.min(2, current + 1));
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      {mode === "onboarding" && <OnboardingStepper step={step} />}

      {apiError && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {apiError}
        </div>
      )}
      {success && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {success}
        </div>
      )}

      {mode === "profile" && (
        <>
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="profile-full-name" className="text-sm font-bold text-stone-800">
                Full name
              </label>
              <input
                id="profile-full-name"
                autoComplete="name"
                value={fields.fullName}
                onChange={(event) => setField("fullName", event.target.value)}
                className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
              />
              {errors.fullName && (
                <p className="mt-2 text-xs font-semibold text-red-700">
                  {errors.fullName}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="profile-budget" className="text-sm font-bold text-stone-800">
                Default food budget
              </label>
              <input
                id="profile-budget"
                inputMode="numeric"
                value={fields.defaultBudget}
                onChange={(event) => setField("defaultBudget", event.target.value)}
                className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
              />
              {errors.defaultBudget && (
                <p className="mt-2 text-xs font-semibold text-red-700">
                  {errors.defaultBudget}
                </p>
              )}
            </div>
          </div>
          <DietAllergenFields
            diet={fields.diet}
            allergens={normalizeAllergens(
              allergenText
                .split(",")
                .map((value) => value.trim())
                .filter(Boolean),
            )}
            allergenText={allergenText}
            onDietChange={(diet) => setField("diet", diet)}
            onAllergenTextChange={setAllergenText}
            allergenError={errors.allergens}
          />
          <LocationFields
            city={fields.city}
            address={fields.address}
            latitude={fields.latitude}
            longitude={fields.longitude}
            onCityChange={(value) => setField("city", value)}
            onAddressChange={(value) => setField("address", value)}
            onLatitudeChange={(value) => setField("latitude", value)}
            onLongitudeChange={(value) => setField("longitude", value)}
            errors={errors}
          />
        </>
      )}

      {mode === "onboarding" && (
        <>
          {step === 0 && (
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="onboarding-full-name" className="text-sm font-bold text-stone-800">
                  Full name
                </label>
                <input
                  id="onboarding-full-name"
                  autoComplete="name"
                  value={fields.fullName}
                  onChange={(event) => setField("fullName", event.target.value)}
                  className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
                />
                {errors.fullName && (
                  <p className="mt-2 text-xs font-semibold text-red-700">
                    {errors.fullName}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="onboarding-budget" className="text-sm font-bold text-stone-800">
                  Default food budget
                </label>
                <input
                  id="onboarding-budget"
                  inputMode="numeric"
                  value={fields.defaultBudget}
                  onChange={(event) => setField("defaultBudget", event.target.value)}
                  className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
                />
                {errors.defaultBudget && (
                  <p className="mt-2 text-xs font-semibold text-red-700">
                    {errors.defaultBudget}
                  </p>
                )}
              </div>
            </div>
          )}
          {step === 1 && (
            <DietAllergenFields
              diet={fields.diet}
              allergens={normalizeAllergens(
                allergenText
                  .split(",")
                  .map((value) => value.trim())
                  .filter(Boolean),
              )}
              allergenText={allergenText}
              onDietChange={(diet) => setField("diet", diet)}
              onAllergenTextChange={setAllergenText}
              allergenError={errors.allergens}
            />
          )}
          {step === 2 && (
            <LocationFields
              city={fields.city}
              address={fields.address}
              latitude={fields.latitude}
              longitude={fields.longitude}
              onCityChange={(value) => setField("city", value)}
              onAddressChange={(value) => setField("address", value)}
              onLatitudeChange={(value) => setField("latitude", value)}
              onLongitudeChange={(value) => setField("longitude", value)}
              errors={errors}
            />
          )}
        </>
      )}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        {mode === "onboarding" && step > 0 && (
          <button
            type="button"
            onClick={() => setStep((current) => Math.max(0, current - 1))}
            className="min-h-12 rounded-2xl border border-stone-300 bg-white px-5 text-sm font-bold text-stone-700"
          >
            Back
          </button>
        )}
        {mode === "onboarding" && step < 2 ? (
          <button
            type="button"
            onClick={continueStep}
            className="min-h-12 rounded-2xl bg-emerald-700 px-5 text-sm font-bold text-white hover:bg-emerald-800"
          >
            Continue
          </button>
        ) : (
          <button
            type="submit"
            disabled={submitting}
            className="min-h-12 rounded-2xl bg-emerald-700 px-5 text-sm font-bold text-white shadow-[0_12px_30px_rgba(5,150,105,.18)] hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting
              ? "Saving..."
              : mode === "onboarding"
                ? "Finish setup"
                : "Save profile"}
          </button>
        )}
      </div>
    </form>
  );
}
