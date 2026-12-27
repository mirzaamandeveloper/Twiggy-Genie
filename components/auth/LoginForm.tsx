"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { postJson } from "../../lib/client/http";
import {
  validateLogin,
  type FieldErrors,
  type LoginFields,
} from "../../lib/client/auth-validation";
import { useSession } from "./SessionProvider";

export function LoginForm() {
  const router = useRouter();
  const { refreshSession } = useSession();
  const [fields, setFields] = useState<LoginFields>({
    email: "",
    password: "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [apiError, setApiError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setApiError("");
    const nextErrors = validateLogin(fields);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    const result = await postJson<{ user: { id: string; email: string } }>(
      "/api/auth/login",
      {
        email: fields.email.trim().toLowerCase(),
        password: fields.password,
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
    <form onSubmit={submit} noValidate className="space-y-5">
      {apiError && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {apiError}
        </div>
      )}
      <div>
        <label htmlFor="login-email" className="text-sm font-bold text-stone-800">
          Email
        </label>
        <input
          id="login-email"
          type="email"
          autoComplete="email"
          value={fields.email}
          onChange={(event) => setFields((value) => ({ ...value, email: event.target.value }))}
          className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? "login-email-error" : undefined}
        />
        {errors.email && (
          <p id="login-email-error" className="mt-2 text-xs font-semibold text-red-700">
            {errors.email}
          </p>
        )}
      </div>
      <div>
        <label htmlFor="login-password" className="text-sm font-bold text-stone-800">
          Password
        </label>
        <input
          id="login-password"
          type="password"
          autoComplete="current-password"
          value={fields.password}
          onChange={(event) => setFields((value) => ({ ...value, password: event.target.value }))}
          className="mt-2 min-h-12 w-full rounded-2xl border border-stone-300 bg-white px-4 text-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
          aria-invalid={Boolean(errors.password)}
          aria-describedby={errors.password ? "login-password-error" : undefined}
        />
        {errors.password && (
          <p id="login-password-error" className="mt-2 text-xs font-semibold text-red-700">
            {errors.password}
          </p>
        )}
      </div>
      <button
        type="submit"
        disabled={submitting}
        className="min-h-12 w-full rounded-2xl bg-emerald-700 px-5 text-sm font-bold text-white shadow-[0_12px_30px_rgba(5,150,105,.18)] transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {submitting ? "Signing in..." : "Sign in"}
      </button>
      <p className="text-center text-sm text-stone-600">
        New to Twiggy?{" "}
        <Link href="/register" className="font-bold text-emerald-700 hover:text-emerald-800">
          Create an account
        </Link>
      </p>
    </form>
  );
}
