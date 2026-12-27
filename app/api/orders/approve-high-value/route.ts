import { z } from "zod";
import { authenticateCommerceRequest } from "../../../../lib/server/commerce-auth";
import { errorResponse, jsonError, parseJson } from "../../../../lib/server/http";
import { consumeRateLimit } from "../../../../lib/server/rate-limit";
import { approveHighValueOrderConfirmation } from "../../../../services/commerce/orders";

const approvalRequestSchema = z
  .object({
    confirmationId: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  })
  .strict();

export async function POST(request: Request): Promise<Response> {
  try {
    const auth = await authenticateCommerceRequest(request, true);
    if ("response" in auth) return auth.response;

    const rate = await consumeRateLimit(auth.database, auth.user.id, {
      action: "high-value-order-approval",
      limit: 10,
      windowMs: 60 * 1_000,
    });
    if (!rate.allowed) {
      return jsonError(
        429,
        "RATE_LIMITED",
        "Too many approval attempts. Please try again shortly.",
        { "Retry-After": String(rate.retryAfterSeconds) },
      );
    }

    const input = await parseJson(request, approvalRequestSchema);
    await approveHighValueOrderConfirmation(
      auth.user.id,
      input.confirmationId,
      auth.database,
    );
    return new Response(null, {
      status: 204,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
