import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb, type Database } from "../../db/client";
import { users, userSessions } from "../../db/schema";
import { createOpaqueToken, hashOpaqueToken } from "./security";

export const SESSION_COOKIE_NAME = "twiggy_session";
export const SESSION_LIFETIME_SECONDS = 60 * 60 * 24 * 14;

export function createSessionRecord(userId: string, now = new Date()) {
  const token = createOpaqueToken();
  return {
    token,
    record: {
      userId,
      tokenHash: hashOpaqueToken(token),
      expiresAt: new Date(now.getTime() + SESSION_LIFETIME_SECONDS * 1_000),
    },
  };
}

export function sessionCookie(token: string, maxAge: number): string {
  const attributes = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (process.env.NODE_ENV === "production") attributes.push("Secure");
  return attributes.join("; ");
}

function readSessionCookie(request: Request): string | null {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return null;

  const entry = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (!entry) return null;

  try {
    return decodeURIComponent(entry.slice(SESSION_COOKIE_NAME.length + 1)) || null;
  } catch {
    return null;
  }
}

export async function getSessionUser(
  request: Request,
  database: Database = getDb(),
  now = new Date(),
): Promise<{ id: string; email: string } | null> {
  const token = readSessionCookie(request);
  if (!token) return null;

  const [sessionUser] = await database
    .select({ id: users.id, email: users.email })
    .from(userSessions)
    .innerJoin(users, eq(userSessions.userId, users.id))
    .where(
      and(
        eq(userSessions.tokenHash, hashOpaqueToken(token)),
        gt(userSessions.expiresAt, now),
        isNull(userSessions.revokedAt),
      ),
    )
    .limit(1);

  return sessionUser ?? null;
}

export async function revokeSession(
  request: Request,
  userId: string,
  database: Database = getDb(),
): Promise<void> {
  const token = readSessionCookie(request);
  if (!token) return;

  const now = new Date();
  await database
    .update(userSessions)
    .set({ revokedAt: now, updatedAt: now })
    .where(
      and(
        eq(userSessions.userId, userId),
        eq(userSessions.tokenHash, hashOpaqueToken(token)),
        isNull(userSessions.revokedAt),
      ),
    );
}
