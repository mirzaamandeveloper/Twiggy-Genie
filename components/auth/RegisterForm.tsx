"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { postJson } from "../../lib/client/http";
import {
  validateRegistration,
  type FieldErrors,
  type RegistrationFields,
} from "../../lib/client/auth-validation";
import { useSession } from "./SessionProvider";

export function RegisterForm() {
  const router = useRouter();
  const { refreshSession } = useSession();
  const [fields, setFields] = useState<RegistrationFields>({
    fullName: "",
    email: "",
    password: "",
    city: "",
    address: "",
    diet: "veg",
    allergens: [],
    defaultBudget: "500",
  });
  const [allergenText, setAllergenText] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [apiError, setApiError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setApiError("");

    const allergens = Array.from(new Set(allergenText
      .split(",")
      .map((value) => value.trim().toLowerCase().replace(/\s+/g, "_"))
      .filter((value) => /^[a-z][a-z0-9_-]*$/.test(value))));
    const nextFields = { ...fields, allergens };
    const nextErrors = validateRegistration(nextFields);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    const result = await postJson<{ user: { id: string; email: string } }>(
      "/api/auth/register",
      {
        fullName: fields.fullName.trim(),
        email: fields.email.trim().toLowerCase(),
        password: fields.password,
        ...(fields.city.trim() ? { city: fields.city.trim() } : {}),
        ...(fields.address.trim() ? { address: fields.address.trim() } : {}),
        diet: fields.diet,
        allergens,
        defaultBudget: fields.defaultBudget.trim()
          ? Number(fields.defaultBudget)
          : 500,
      },
    );
    setSubmitting(false);
    if (!result.ok) {
      setApiError(result.error);
      return;
    }
    await refreshSession();
    router.replace("/dashboard");
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {apiError && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {apiError}
        </div>
      )}
      <div>
        <label htmlFor="register-name" className="text-sm font-bold text-stone-800">
          Full name
        </label>
        <input
          id="register-name"
          autoComplete="name"
          value={fields.fullName}
          onChange={(event) => setFields((value) => ({ ...value, fullName: event.target.value }))}
          className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
        />
        {errors.fullName && <p className="mt-2 text-xs font-semibold text-red-700">{errors.fullName}</p>}
      </div>
      <div>
        <label htmlFor="register-email" className="text-sm font-bold text-stone-800">
          Email
        </label>
        <input
          id="register-email"
          type="email"
          autoComplete="email"
          value={fields.email}
          onChange={(event) => setFields((value) => ({ ...value, email: event.target.value }))}
          className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
        />
        {errors.email && <p className="mt-2 text-xs font-semibold text-red-700">{errors.email}</p>}
      </div>
      <div>
        <label htmlFor="register-password" className="text-sm font-bold text-stone-800">
          Password
        </label>
        <input
          id="register-password"
          type="password"
          autoComplete="new-password"
          value={fields.password}
          onChange={(event) => setFields((value) => ({ ...value, password: event.target.value }))}
          className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
        />
        {errors.password && <p className="mt-2 text-xs font-semibold text-red-700">{errors.password}</p>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="register-city" className="text-sm font-bold text-stone-800">
            City <span className="font-normal text-stone-400">(optional)</span>
          </label>
          <input
            id="register-city"
            autoComplete="address-level2"
            value={fields.city}
            onChange={(event) => setFields((value) => ({ ...value, city: event.target.value }))}
            className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
          />
          {errors.city && <p className="mt-2 text-xs font-semibold text-red-700">{errors.city}</p>}
        </div>
        <div>
          <label htmlFor="register-budget" className="text-sm font-bold text-stone-800">
            Default budget
          </label>
          <input
            id="register-budget"
            inputMode="numeric"
            value={fields.defaultBudget}
            onChange={(event) => setFields((value) => ({ ...value, defaultBudget: event.target.value }))}
            className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
          />
          {errors.defaultBudget && <p className="mt-2 text-xs font-semibold text-red-700">{errors.defaultBudget}</p>}
        </div>
      </div>
      <div>
        <label htmlFor="register-address" className="text-sm font-bold text-stone-800">
          Delivery address <span className="font-normal text-stone-400">(optional)</span>
        </label>
        <input
          id="register-address"
          autoComplete="street-address"
          value={fields.address}
          onChange={(event) => setFields((value) => ({ ...value, address: event.target.value }))}
          className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
        />
        {errors.address && <p className="mt-2 text-xs font-semibold text-red-700">{errors.address}</p>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="register-diet" className="text-sm font-bold text-stone-800">
            Diet preference
          </label>
          <select
            id="register-diet"
            value={fields.diet}
            onChange={(event) => setFields((value) => ({
              ...value,
              diet: event.target.value as RegistrationFields["diet"],
            }))}
            className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
          >
            <option value="veg">Vegetarian</option>
            <option value="jain">Jain</option>
            <option value="eggetarian">Eggetarian</option>
            <option value="nonveg">Non-vegetarian</option>
          </select>
        </div>
        <div>
          <label htmlFor="register-allergens" className="text-sm font-bold text-stone-800">
            Allergens <span className="font-normal text-stone-400">(optional)</span>
          </label>
          <input
            id="register-allergens"
            placeholder="peanut, dairy"
            value={allergenText}
            onChange={(event) => setAllergenText(event.target.value)}
            className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
          />
        </div>
      </div>
      <button
        type="submit"
        disabled={submitting}
        className="min-h-12 w-full rounded-2xl bg-emerald-700 px-5 text-sm font-bold text-white shadow-[0_12px_30px_rgba(5,150,105,.18)] transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {submitting ? "Creating account..." : "Create account"}
      </button>
      <p className="text-center text-sm text-stone-600">
        Already have an account?{" "}
        <Link href="/login" className="font-bold text-emerald-700 hover:text-emerald-800">
          Sign in
        </Link>
      </p>
    </form>
  );
}

