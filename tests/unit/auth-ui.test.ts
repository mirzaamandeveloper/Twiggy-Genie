import { afterEach, describe, expect, it, vi } from "vitest";

import {
  validateLogin,
  validateRegistration,
  type RegistrationFields,
} from "../../lib/client/auth-validation";
import {
  fetchSession,
  logoutSession,
  protectedRouteDecision,
} from "../../lib/client/session";

const registrationFields: RegistrationFields = {
  fullName: "Twiggy User",
  email: "twiggy@example.test",
  password: "a-secure-password",
  city: "Bengaluru",
  address: "Test address",
  diet: "veg",
  allergens: [],
  defaultBudget: "500",
};

describe("authentication UI validation", () => {
  it("validates login email and password", () => {
    expect(validateLogin({ email: "not-an-email", password: "" })).toEqual({
      email: "Enter a valid email address.",
      password: "Enter your password.",
    });
    expect(
      validateLogin({ email: "user@example.test", password: "password" }),
    ).toEqual({});
  });

  it("validates registration name and password length", () => {
    expect(
      validateRegistration({
        ...registrationFields,
        fullName: "",
        password: "short",
      }),
    ).toMatchObject({
      fullName: "Enter your name (up to 120 characters).",
      password: "Use at least 12 characters.",
    });
  });

  it("validates registration budget bounds", () => {
    expect(
      validateRegistration({
        ...registrationFields,
        defaultBudget: "1000001",
      }),
    ).toMatchObject({
      defaultBudget: "Enter a whole budget between 0 and 1,000,000.",
    });
  });
});

describe("session UI behavior", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns protected-route loading, redirect and render decisions", () => {
    expect(protectedRouteDecision("loading")).toBe("wait");
    expect(protectedRouteDecision("unauthenticated")).toBe("redirect");
    expect(protectedRouteDecision("authenticated")).toBe("render");
  });

  it("loads an authenticated session without exposing credentials", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            user: { id: "user-1", email: "user@example.test" },
            profile: null,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );

    await expect(fetchSession()).resolves.toMatchObject({
      ok: true,
      data: {
        user: { id: "user-1", email: "user@example.test" },
        profile: null,
      },
    });
  });

  it("maps unauthenticated and network session failures safely", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { code: "UNAUTHENTICATED", message: "Sign in to continue." },
          }),
          { status: 401, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    await expect(fetchSession()).resolves.toMatchObject({
      ok: false,
      status: 401,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("network unavailable")),
    );
    await expect(fetchSession()).resolves.toMatchObject({
      ok: false,
      status: 0,
    });
  });

  it("clears session state only after a successful logout response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ loggedOut: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    await expect(logoutSession()).resolves.toEqual({ ok: true });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { code: "INTERNAL_ERROR", message: "Could not log out." },
          }),
          { status: 500, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    await expect(logoutSession()).resolves.toMatchObject({ ok: false });
  });
});
