import { getDb } from "../../../../db/client";
import { errorResponse, jsonError, parseJson } from "../../../../lib/server/http";
import {
  consumeRateLimit,
  resolveClientAddress,
} from "../../../../lib/server/rate-limit";
import { sameOriginError } from "../../../../lib/server/csrf";
import {
  SESSION_LIFETIME_SECONDS,
  sessionCookie,
} from "../../../../lib/server/sessions";
import { loginSchema } from "../../../../lib/server/validation";
import {
  authenticateUser,
  createUserSession,
} from "../../../../services/auth";

export async function POST(request: Request): Promise<Response> {
  try {
    const originError = sameOriginError(request);
    if (originError) return originError;

    const client = resolveClientAddress(request);
    if (!client.available) {
      return jsonError(503, "RATE_LIMIT_UNAVAILABLE", "Login is temporarily unavailable.");
    }

    const database = getDb();
    const rate = await consumeRateLimit(database, client.address, {
      action: "login",
      limit: 10,
      windowMs: 15 * 60 * 1_000,
    });
    if (!rate.allowed) {
      return jsonError(
        429,
        "RATE_LIMITED",
        "Too many login attempts. Try again later.",
        { "Retry-After": String(rate.retryAfterSeconds) },
      );
    }

    const input = await parseJson(request, loginSchema);
    const user = await authenticateUser(input.email, input.password, database);
    if (!user) {
      return jsonError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
    }

    const token = await createUserSession(user.id, database);
    return Response.json(
      { user },
      {
        headers: {
          "Set-Cookie": sessionCookie(token, SESSION_LIFETIME_SECONDS),
        },
      },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
