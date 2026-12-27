import { createHash, randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import { count, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb, getPool, closeDatabasePool } from "../../db/client";
import {
  authRateLimits,
  dishes,
  mcpTokens,
  restaurants,
  userSessions,
  users,
} from "../../db/schema";
import { resolveClientAddress } from "../../lib/server/rate-limit";
import {
  SESSION_COOKIE_NAME,
  SESSION_LIFETIME_SECONDS,
  createSessionRecord,
} from "../../lib/server/sessions";
import { hashOpaqueToken } from "../../lib/server/security";
import {
  EVALUATION_TOKEN_LIFETIME_MS,
  createEvaluationUserAndToken,
  resolveMcpToken,
} from "../../services/auth";
import { getUserProfile } from "../../services/profile";
import { POST as evalToken } from "../../app/api/eval/token/route";
import { POST as login } from "../../app/api/auth/login/route";
import { POST as logout } from "../../app/api/auth/logout/route";
import { GET as currentUser } from "../../app/api/auth/me/route";
import { POST as register } from "../../app/api/auth/register/route";
import { GET as getProfile, PATCH as updateProfile } from "../../app/api/profile/route";
import {
  DELETE as revokeTokens,
  POST as issueToken,
} from "../../app/api/profile/mcp-token/route";

const nodeEnv = process.env.NODE_ENV;
if (nodeEnv === "test") Reflect.deleteProperty(process.env, "NODE_ENV");
loadEnvConfig(process.cwd(), true);
Reflect.set(process.env, "NODE_ENV", nodeEnv ?? "test");

const originalAppUrl = process.env.APP_URL;
Reflect.set(process.env, "APP_URL", "http://localhost");
const database = getDb("test");
const createdUserIds = new Set<string>();
const rateLimitActions = ["register", "login", "eval-token"];

function jsonRequest(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    origin?: string | null;
  } = {},
): Request {
  const headers = new Headers();
  if (options.origin !== null) {
    headers.set("origin", options.origin ?? "http://localhost");
  }
  if (options.body !== undefined) headers.set("content-type", "application/json");
  if (options.cookie) headers.set("cookie", options.cookie);
  return new Request(`http://localhost${path}`, {
    method: options.method ?? (options.body === undefined ? "GET" : "POST"),
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
}

function cookieFrom(response: Response): string {
  const setCookie = response.headers.get("set-cookie");
  expect(setCookie).not.toBeNull();
  return setCookie?.split(";")[0] ?? "";
}

async function responseJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

describe("P1 test-database integration", () => {
  beforeAll(async () => {
    expect(process.env.TEST_DATABASE_URL).toBeTruthy();
    expect(process.env.NODE_ENV).toBe("test");
    const health = await getPool("test").query("SELECT 1 AS ok");
    expect(health.rows[0]?.ok).toBe(1);
  });

  afterAll(async () => {
    if (createdUserIds.size > 0) {
      await database
        .delete(users)
        .where(inArray(users.id, [...createdUserIds]));
    }

    const client = resolveClientAddress(new Request("http://localhost"), {
      environment: "test",
    });
    if (client.available) {
      const buckets = rateLimitActions.map((action) =>
        createHash("sha256")
          .update(`${action}\0${client.address}`)
          .digest("hex"),
      );
      await database
        .delete(authRateLimits)
        .where(inArray(authRateLimits.bucketHash, buckets));
    }
    await closeDatabasePool("test");
    if (originalAppUrl === undefined) {
      Reflect.deleteProperty(process.env, "APP_URL");
    } else {
      Reflect.set(process.env, "APP_URL", originalAppUrl);
    }
  });

  it("fails closed when production has no authenticated proxy client address", async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    const originalProxySecret = process.env.TRUSTED_PROXY_SECRET;
    Reflect.set(process.env, "NODE_ENV", "production");
    Reflect.deleteProperty(process.env, "TRUSTED_PROXY_SECRET");
    try {
      const response = await register(
        jsonRequest("/api/auth/register", {
          body: {
            fullName: "Blocked User",
            email: `blocked-${randomUUID()}@example.test`,
            password: "integration-test-password-93",
          },
        }),
      );

      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({
        error: { code: "RATE_LIMIT_UNAVAILABLE" },
      });
    } finally {
      if (originalNodeEnv === undefined) {
        Reflect.deleteProperty(process.env, "NODE_ENV");
      } else {
        Reflect.set(process.env, "NODE_ENV", originalNodeEnv);
      }
      if (originalProxySecret === undefined) {
        Reflect.deleteProperty(process.env, "TRUSTED_PROXY_SECRET");
      } else {
        Reflect.set(process.env, "TRUSTED_PROXY_SECRET", originalProxySecret);
      }
    }
  });

  it("migrates and seeds the canonical dataset without changing source identifiers", async () => {
    const [restaurantCount] = await database
      .select({ count: count() })
      .from(restaurants);
    const [dishCount] = await database.select({ count: count() }).from(dishes);

    expect(restaurantCount.count).toBe(120);
    expect(dishCount.count).toBe(3_000);

    const [firstRestaurant] = await database
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(eq(restaurants.id, "R001"));
    const [lastDish] = await database
      .select({ id: dishes.id })
      .from(dishes)
      .where(eq(dishes.id, "D3000"));

    expect(firstRestaurant?.id).toBe("R001");
    expect(lastDish?.id).toBe("D3000");
  });

  it("supports registration, login, sessions, profile isolation, and token lifecycle", async () => {
    const email = `p1-${randomUUID()}@example.test`;
    const password = "integration-test-password-93";
    const missingOrigin = await register(
      jsonRequest("/api/auth/register", {
        origin: null,
        body: { fullName: "Blocked User", email, password },
      }),
    );
    const foreignOrigin = await register(
      jsonRequest("/api/auth/register", {
        origin: "https://attacker.example",
        body: { fullName: "Blocked User", email, password },
      }),
    );
    expect(missingOrigin.status).toBe(403);
    expect(foreignOrigin.status).toBe(403);

    const registration = await register(
      jsonRequest("/api/auth/register", {
        body: {
          fullName: "Integration User",
          email,
          password,
          city: "Hyderabad",
          diet: "veg",
          allergens: ["Peanut"],
          defaultBudget: 500,
        },
      }),
    );

    expect(registration.status).toBe(201);
    expect(registration.headers.get("set-cookie")).toContain("HttpOnly");
    const registered = await responseJson<{ user: { id: string; email: string } }>(
      registration,
    );
    createdUserIds.add(registered.user.id);
    const registrationCookie = cookieFrom(registration);

    const [storedUser] = await database
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, registered.user.id));
    expect(storedUser.passwordHash).toMatch(/^\$argon2id\$/);
    expect(storedUser.passwordHash).not.toBe(password);

    const duplicate = await register(
      jsonRequest("/api/auth/register", {
        body: {
          fullName: "Duplicate User",
          email: email.toUpperCase(),
          password,
        },
      }),
    );
    expect(duplicate.status).toBe(409);

    const unauthenticated = await getProfile(
      jsonRequest("/api/profile", { method: "GET" }),
    );
    expect(unauthenticated.status).toBe(401);

    const profileUpdate = await updateProfile(
      jsonRequest("/api/profile", {
        method: "PATCH",
        cookie: registrationCookie,
        body: {
          city: "Secunderabad",
          diet: "jain",
          allergens: ["Peanut", "Tree Nut"],
          defaultBudget: 750,
        },
      }),
    );
    expect(profileUpdate.status).toBe(200);
    const updated = await responseJson<{
      profile: { city: string; diet: string; allergens: string[]; defaultBudget: number };
    }>(profileUpdate);
    expect(updated.profile).toMatchObject({
      city: "Secunderabad",
      diet: "jain",
      allergens: ["peanut", "tree_nut"],
      defaultBudget: 750,
    });

    const crossOriginProfileUpdate = await updateProfile(
      jsonRequest("/api/profile", {
        method: "PATCH",
        origin: "https://attacker.example",
        cookie: registrationCookie,
        body: { city: "Attacker City" },
      }),
    );
    expect(crossOriginProfileUpdate.status).toBe(403);

    const invalidDiet = await updateProfile(
      jsonRequest("/api/profile", {
        method: "PATCH",
        cookie: registrationCookie,
        body: { diet: "vegan" },
      }),
    );
    expect(invalidDiet.status).toBe(400);

    const secondRegistration = await register(
      jsonRequest("/api/auth/register", {
        body: {
          fullName: "Second User",
          email: `p1-${randomUUID()}@example.test`,
          password,
          city: "Pune",
        },
      }),
    );
    expect(secondRegistration.status).toBe(201);
    const secondUser = await responseJson<{ user: { id: string } }>(
      secondRegistration,
    );
    createdUserIds.add(secondUser.user.id);

    const profileSeenByFirstUser = await getProfile(
      jsonRequest("/api/profile?userId=" + secondUser.user.id, {
        method: "GET",
        cookie: registrationCookie,
      }),
    );
    const firstProfile = await responseJson<{
      profile: { fullName: string; city: string | null };
    }>(profileSeenByFirstUser);
    expect(firstProfile.profile).toMatchObject({
      fullName: "Integration User",
      city: "Secunderabad",
    });

    const attemptedCrossUserUpdate = await updateProfile(
      jsonRequest("/api/profile", {
        method: "PATCH",
        cookie: registrationCookie,
        body: { userId: secondUser.user.id, city: "Attacker City" },
      }),
    );
    expect(attemptedCrossUserUpdate.status).toBe(400);
    expect(await getUserProfile(secondUser.user.id, database)).toMatchObject({
      fullName: "Second User",
      city: "Pune",
    });

    const wrongPassword = await login(
      jsonRequest("/api/auth/login", {
        body: { email, password: "incorrect-integration-password" },
      }),
    );
    expect(wrongPassword.status).toBe(401);
    const crossOriginLogin = await login(
      jsonRequest("/api/auth/login", {
        origin: "https://attacker.example",
        body: { email, password },
      }),
    );
    expect(crossOriginLogin.status).toBe(403);

    const loginResponse = await login(
      jsonRequest("/api/auth/login", { body: { email, password } }),
    );
    expect(loginResponse.status).toBe(200);
    const loginCookie = cookieFrom(loginResponse);

    const authenticated = await currentUser(
      jsonRequest("/api/auth/me", { cookie: loginCookie }),
    );
    expect(authenticated.status).toBe(200);

    const expiredSession = createSessionRecord(
      registered.user.id,
      new Date(Date.now() - SESSION_LIFETIME_SECONDS * 1_000 - 1_000),
    );
    await database.insert(userSessions).values(expiredSession.record);
    const expiredResponse = await currentUser(
      jsonRequest("/api/auth/me", {
        cookie: `${SESSION_COOKIE_NAME}=${expiredSession.token}`,
      }),
    );
    expect(expiredResponse.status).toBe(401);

    const crossOriginTokenIssue = await issueToken(
      jsonRequest("/api/profile/mcp-token", {
        origin: "https://attacker.example",
        cookie: loginCookie,
      }),
    );
    expect(crossOriginTokenIssue.status).toBe(403);

    const issuedResponse = await issueToken(
      jsonRequest("/api/profile/mcp-token", { cookie: loginCookie }),
    );
    expect(issuedResponse.status).toBe(201);
    expect(issuedResponse.headers.get("cache-control")).toBe("no-store");
    const issued = await responseJson<{ token: string }>(issuedResponse);
    expect(await resolveMcpToken(issued.token, database)).toMatchObject({
      id: registered.user.id,
      email: registered.user.email,
    });

    const crossOriginRevocation = await revokeTokens(
      jsonRequest("/api/profile/mcp-token", {
        method: "DELETE",
        origin: "https://attacker.example",
        cookie: loginCookie,
      }),
    );
    expect(crossOriginRevocation.status).toBe(403);

    const revokedResponse = await revokeTokens(
      jsonRequest("/api/profile/mcp-token", {
        method: "DELETE",
        cookie: loginCookie,
      }),
    );
    expect(revokedResponse.status).toBe(204);
    expect(await resolveMcpToken(issued.token, database)).toBeNull();

    const crossOriginLogout = await logout(
      jsonRequest("/api/auth/logout", {
        method: "POST",
        origin: "https://attacker.example",
        cookie: loginCookie,
      }),
    );
    expect(crossOriginLogout.status).toBe(403);
    expect(
      (
        await currentUser(
          jsonRequest("/api/auth/me", { cookie: loginCookie }),
        )
      ).status,
    ).toBe(200);

    const logoutResponse = await logout(
      jsonRequest("/api/auth/logout", {
        method: "POST",
        cookie: loginCookie,
      }),
    );
    expect(logoutResponse.status).toBe(200);
    expect(
      (
        await currentUser(
          jsonRequest("/api/auth/me", { cookie: loginCookie }),
        )
      ).status,
    ).toBe(401);
  }, 30_000);

  it("issues evaluation tokens bound to fresh users and rejects expired tokens", async () => {
    const invalid = await evalToken(
      jsonRequest("/api/eval/token", {
        origin: null,
        body: {
          diet: "vegan",
          allergens: [],
          city: "Hyderabad",
          budget: 500,
        },
      }),
    );
    expect(invalid.status).toBe(400);

    const response = await evalToken(
      jsonRequest("/api/eval/token", {
        origin: null,
        body: {
          diet: "eggetarian",
          allergens: ["Peanut"],
          city: "Hyderabad",
          budget: 500,
        },
      }),
    );
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const { token } = await responseJson<{ token: string }>(response);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const [storedToken] = await database
      .select({ userId: mcpTokens.userId, tokenHash: mcpTokens.tokenHash })
      .from(mcpTokens)
      .where(eq(mcpTokens.tokenHash, hashOpaqueToken(token)));
    expect(storedToken.tokenHash).not.toBe(token);
    createdUserIds.add(storedToken.userId);
    expect(await resolveMcpToken(token, database)).toMatchObject({
      id: storedToken.userId,
      email: expect.stringMatching(/^evaluation-.*@twiggy\.invalid$/),
    });
    expect(await getUserProfile(storedToken.userId, database)).toMatchObject({
      diet: "eggetarian",
      allergens: ["peanut"],
      city: "Hyderabad",
      defaultBudget: 500,
    });

    const expiredRawToken = await createEvaluationUserAndToken(
      {
        diet: "veg",
        allergens: [],
        city: "Hyderabad",
        budget: 500,
      },
      database,
      new Date(Date.now() - EVALUATION_TOKEN_LIFETIME_MS - 60_000),
    );
    const [expiredToken] = await database
      .select({ userId: mcpTokens.userId })
      .from(mcpTokens)
      .where(eq(mcpTokens.tokenHash, hashOpaqueToken(expiredRawToken)));
    createdUserIds.add(expiredToken.userId);
    expect(await resolveMcpToken(expiredRawToken, database)).toBeNull();
  });
});
