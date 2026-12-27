import { randomUUID } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb, type Database } from "../db/client";
import {
  mcpTokens,
  userAllergens,
  userDietaryPreferences,
  userProfiles,
  userSessions,
  users,
} from "../db/schema";
import type {
  EvaluationTokenInput,
  RegistrationInput,
} from "../lib/server/validation";
import { createSessionRecord } from "../lib/server/sessions";
import { createOpaqueToken, hashOpaqueToken, hashPassword, verifyPassword } from "../lib/server/security";

export class EmailAlreadyRegisteredError extends Error {}
export class TokenCollisionError extends Error {}

export const EVALUATION_TOKEN_LIFETIME_MS = 24 * 60 * 60 * 1_000;
export const MCP_TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1_000;
export const CHAT_MCP_TOKEN_LIFETIME_MS = 2 * 60 * 1_000;

function isUniqueViolation(error: unknown): boolean {
  const visited = new Set<object>();
  let current: unknown = error;
  while (typeof current === "object" && current !== null && !visited.has(current)) {
    visited.add(current);
    if ("code" in current && current.code === "23505") return true;
    current = "cause" in current ? current.cause : undefined;
  }
  return false;
}

export async function registerUser(
  input: RegistrationInput,
  database: Database = getDb(),
): Promise<{ id: string; email: string; sessionToken: string }> {
  const passwordHash = await hashPassword(input.password);

  try {
    return await database.transaction(async (transaction) => {
      const [user] = await transaction
        .insert(users)
        .values({ email: input.email, passwordHash })
        .returning({ id: users.id, email: users.email });

      await transaction.insert(userProfiles).values({
        userId: user.id,
        fullName: input.fullName,
        city: input.city,
        address: input.address,
        latitude: input.latitude,
        longitude: input.longitude,
        defaultBudget: input.defaultBudget,
      });

      await transaction.insert(userDietaryPreferences).values({
        userId: user.id,
        diet: input.diet,
      });

      if (input.allergens.length > 0) {
        await transaction.insert(userAllergens).values(
          input.allergens.map((allergen) => ({ userId: user.id, allergen })),
        );
      }

      const session = createSessionRecord(user.id);
      await transaction.insert(userSessions).values(session.record);

      return { id: user.id, email: user.email, sessionToken: session.token };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new EmailAlreadyRegisteredError();
    throw error;
  }
}

export async function authenticateUser(
  email: string,
  password: string,
  database: Database = getDb(),
): Promise<{ id: string; email: string } | null> {
  const [user] = await database
    .select({
      id: users.id,
      email: users.email,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (!user?.passwordHash) return null;
  if (!(await verifyPassword(user.passwordHash, password))) return null;
  return { id: user.id, email: user.email };
}

export async function createUserSession(
  userId: string,
  database: Database = getDb(),
): Promise<string> {
  const session = createSessionRecord(userId);
  await database.insert(userSessions).values(session.record);
  return session.token;
}

export async function createEvaluationUserAndToken(
  input: EvaluationTokenInput,
  database: Database = getDb(),
  now = new Date(),
): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const rawToken = createOpaqueToken();
    const email = `evaluation-${randomUUID()}@twiggy.invalid`;

    try {
      await database.transaction(async (transaction) => {
        const [user] = await transaction
          .insert(users)
          .values({ email, passwordHash: null })
          .returning({ id: users.id });

        await transaction.insert(userProfiles).values({
          userId: user.id,
          fullName: "Evaluation User",
          city: input.city,
          defaultBudget: input.budget,
        });
        await transaction.insert(userDietaryPreferences).values({
          userId: user.id,
          diet: input.diet,
        });
        if (input.allergens.length > 0) {
          await transaction.insert(userAllergens).values(
            input.allergens.map((allergen) => ({ userId: user.id, allergen })),
          );
        }

        const inserted = await transaction
          .insert(mcpTokens)
          .values({
            userId: user.id,
            tokenHash: hashOpaqueToken(rawToken),
            expiresAt: new Date(now.getTime() + EVALUATION_TOKEN_LIFETIME_MS),
          })
          .onConflictDoNothing({ target: mcpTokens.tokenHash })
          .returning({ id: mcpTokens.id });

        if (inserted.length !== 1) throw new TokenCollisionError();
      });
      return rawToken;
    } catch (error) {
      if (!(error instanceof TokenCollisionError)) throw error;
    }
  }

  throw new TokenCollisionError();
}

async function issueMcpToken(
  userId: string,
  lifetimeMs: number,
  database: Database,
  now: Date,
): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const rawToken = createOpaqueToken();
    const inserted = await database
      .insert(mcpTokens)
      .values({
        userId,
        tokenHash: hashOpaqueToken(rawToken),
        expiresAt: new Date(now.getTime() + lifetimeMs),
      })
      .onConflictDoNothing({ target: mcpTokens.tokenHash })
      .returning({ id: mcpTokens.id });
    if (inserted.length === 1) return rawToken;
  }

  throw new TokenCollisionError();
}

export function createMcpToken(
  userId: string,
  database: Database = getDb(),
  now = new Date(),
): Promise<string> {
  return issueMcpToken(userId, MCP_TOKEN_LIFETIME_MS, database, now);
}

export function createShortLivedMcpToken(
  userId: string,
  database: Database = getDb(),
  now = new Date(),
): Promise<string> {
  return issueMcpToken(userId, CHAT_MCP_TOKEN_LIFETIME_MS, database, now);
}

export async function revokeMcpTokens(
  userId: string,
  database: Database = getDb(),
): Promise<void> {
  const now = new Date();
  await database
    .update(mcpTokens)
    .set({ revokedAt: now, updatedAt: now })
    .where(eq(mcpTokens.userId, userId));
}

export async function revokeMcpToken(
  userId: string,
  rawToken: string,
  database: Database = getDb(),
  now = new Date(),
): Promise<boolean> {
  const [revoked] = await database
    .update(mcpTokens)
    .set({ revokedAt: now, updatedAt: now })
    .where(
      and(
        eq(mcpTokens.userId, userId),
        eq(mcpTokens.tokenHash, hashOpaqueToken(rawToken)),
        isNull(mcpTokens.revokedAt),
      ),
    )
    .returning({ id: mcpTokens.id });

  return revoked !== undefined;
}

export async function resolveMcpToken(
  rawToken: string,
  database: Database = getDb(),
  now = new Date(),
): Promise<{ id: string; email: string; expiresAt: Date } | null> {
  const tokenHash = hashOpaqueToken(rawToken);
  const [valid] = await database
    .select({
      id: users.id,
      email: users.email,
      tokenId: mcpTokens.id,
      expiresAt: mcpTokens.expiresAt,
    })
    .from(mcpTokens)
    .innerJoin(users, eq(mcpTokens.userId, users.id))
    .where(
      and(
        eq(mcpTokens.tokenHash, tokenHash),
        gt(mcpTokens.expiresAt, now),
        isNull(mcpTokens.revokedAt),
      ),
    )
    .limit(1);

  if (!valid) return null;

  await database
    .update(mcpTokens)
    .set({ lastUsedAt: now, updatedAt: now })
    .where(eq(mcpTokens.id, valid.tokenId));

  return { id: valid.id, email: valid.email, expiresAt: valid.expiresAt };
}

export async function hasPasswordHashForUser(
  userId: string,
  database: Database = getDb(),
): Promise<boolean> {
  const [user] = await database
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return Boolean(user?.passwordHash);
}
