import { getDb } from "../../../../db/client";
import {
  consumeRateLimit,
  resolveClientAddress,
} from "../../../../lib/server/rate-limit";
import { sameOriginError } from "../../../../lib/server/csrf";
import { errorResponse, jsonError, parseJson } from "../../../../lib/server/http";
import {
  SESSION_LIFETIME_SECONDS,
  sessionCookie,
} from "../../../../lib/server/sessions";
import { registrationSchema } from "../../../../lib/server/validation";
import {
  EmailAlreadyRegisteredError,
  registerUser,
} from "../../../../services/auth";

export async function POST(request: Request): Promise<Response> {
  try {
    const originError = sameOriginError(request);
    if (originError) return originError;

    const client = resolveClientAddress(request);
    if (!client.available) {
      return jsonError(
        503,
        "RATE_LIMIT_UNAVAILABLE",
        "Registration is temporarily unavailable.",
      );
    }

    const database = getDb();
    const rate = await consumeRateLimit(database, client.address, {
      action: "register",
      limit: 10,
      windowMs: 15 * 60 * 1_000,
    });
    if (!rate.allowed) {
      return jsonError(
        429,
        "RATE_LIMITED",
        "Too many registration attempts. Try again later.",
        { "Retry-After": String(rate.retryAfterSeconds) },
      );
    }

    const input = await parseJson(request, registrationSchema);
    const result = await registerUser(input, database);
    return Response.json(
      { user: { id: result.id, email: result.email } },
      {
        status: 201,
        headers: {
          "Set-Cookie": sessionCookie(
            result.sessionToken,
            SESSION_LIFETIME_SECONDS,
          ),
        },
      },
    );
  } catch (error) {
    if (error instanceof EmailAlreadyRegisteredError) {
      return jsonError(409, "EMAIL_ALREADY_REGISTERED", "That email is unavailable.");
    }
    return errorResponse(error);
  }
}
