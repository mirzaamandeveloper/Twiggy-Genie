import { timingSafeEqual, createHash } from "node:crypto";
import { isIP } from "node:net";
import { sql } from "drizzle-orm";
import { authRateLimits } from "../../db/schema";
import type { Database } from "../../db/client";

interface RateLimitOptions {
  action: string;
  limit: number;
  windowMs: number;
}

export interface ClientAddressOptions {
  environment?: string;
  trustedProxySecret?: string | null;
}

export type ClientAddressResolution =
  | { available: true; address: string }
  | { available: false };

export function resolveClientAddress(
  request: Request,
  options: ClientAddressOptions = {},
): ClientAddressResolution {
  const environment = options.environment ?? process.env.NODE_ENV ?? "development";
  if (environment !== "production") {
    return {
      available: true,
      address: `local:${environment}:${process.pid}`,
    };
  }

  const secret =
    options.trustedProxySecret === undefined
      ? process.env.TRUSTED_PROXY_SECRET
      : options.trustedProxySecret;
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    return { available: false };
  }

  const presentedSecret = request.headers.get("x-twiggy-proxy-secret");
  if (!presentedSecret) return { available: false };
  const expectedBytes = Buffer.from(secret, "utf8");
  const presentedBytes = Buffer.from(presentedSecret, "utf8");
  if (
    presentedBytes.length !== expectedBytes.length ||
    !timingSafeEqual(presentedBytes, expectedBytes)
  ) {
    return { available: false };
  }

  const forwardedAddress = request.headers.get("x-forwarded-for")?.trim();
  if (
    !forwardedAddress ||
    forwardedAddress.includes(",") ||
    isIP(forwardedAddress) === 0
  ) {
    return { available: false };
  }

  return { available: true, address: forwardedAddress };
}

export async function consumeRateLimit(
  database: Database,
  clientAddress: string,
  options: RateLimitOptions,
  now = new Date(),
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const bucketHash = createHash("sha256")
    .update(`${options.action}\0${clientAddress}`)
    .digest("hex");
  const cutoff = new Date(now.getTime() - options.windowMs);

  const [bucket] = await database
    .insert(authRateLimits)
    .values({
      bucketHash,
      action: options.action,
      hitCount: 1,
      windowStartedAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [authRateLimits.bucketHash, authRateLimits.action],
      set: {
        hitCount: sql`CASE WHEN ${authRateLimits.windowStartedAt} <= ${cutoff} THEN 1 ELSE ${authRateLimits.hitCount} + 1 END`,
        windowStartedAt: sql`CASE WHEN ${authRateLimits.windowStartedAt} <= ${cutoff} THEN ${now} ELSE ${authRateLimits.windowStartedAt} END`,
        updatedAt: now,
      },
    })
    .returning({
      hitCount: authRateLimits.hitCount,
      windowStartedAt: authRateLimits.windowStartedAt,
    });

  const retryAfterSeconds = Math.max(
    1,
    Math.ceil(
      (bucket.windowStartedAt.getTime() + options.windowMs - now.getTime()) / 1_000,
    ),
  );

  return {
    allowed: bucket.hitCount <= options.limit,
    retryAfterSeconds,
  };
}
