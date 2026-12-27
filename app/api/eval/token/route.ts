import { getDb } from "../../../../db/client";
import { errorResponse, jsonError, parseJson } from "../../../../lib/server/http";
import {
  consumeRateLimit,
  resolveClientAddress,
} from "../../../../lib/server/rate-limit";
import { evaluationTokenSchema } from "../../../../lib/server/validation";
import { createEvaluationUserAndToken } from "../../../../services/auth";

export async function POST(request: Request): Promise<Response> {
  try {
    const issuanceSetting = process.env.EVALUATION_TOKEN_ISSUANCE_ENABLED;
    if (issuanceSetting !== "true") {
      if (issuanceSetting !== undefined && issuanceSetting !== "false") {
        console.error(
          "Invalid EVALUATION_TOKEN_ISSUANCE_ENABLED configuration; expected exactly 'true' or 'false'.",
        );
      }
      return jsonError(
        503,
        "EVALUATION_TOKEN_UNAVAILABLE",
        "Evaluation token issuance is temporarily unavailable.",
      );
    }

    const client = resolveClientAddress(request);
    if (!client.available) {
      return jsonError(
        503,
        "RATE_LIMIT_UNAVAILABLE",
        "Token issuance is temporarily unavailable.",
      );
    }

    const database = getDb();
    const rate = await consumeRateLimit(database, client.address, {
      action: "eval-token",
      limit: 60,
      windowMs: 60 * 60 * 1_000,
    });
    if (!rate.allowed) {
      return jsonError(
        429,
        "RATE_LIMITED",
        "Too many token requests. Try again later.",
        { "Retry-After": String(rate.retryAfterSeconds) },
      );
    }

    const input = await parseJson(request, evaluationTokenSchema);
    const token = await createEvaluationUserAndToken(input, database);
    return Response.json(
      { token },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
