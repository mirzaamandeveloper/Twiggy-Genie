import { z } from "zod";
import { authenticateCommerceRequest } from "../../../../lib/server/commerce-auth";
import {
  ChatOrderApprovalConfigurationError,
  createChatHighValueApprovalHandle,
  InvalidChatOrderApprovalError,
  openChatOrderApprovalHandle,
} from "../../../../lib/server/chat-order-approval";
import { errorResponse, jsonError, parseJson } from "../../../../lib/server/http";
import { consumeRateLimit } from "../../../../lib/server/rate-limit";
import {
  approveHighValueOrderConfirmation,
  approveOrderConfirmation,
  placeOrder,
} from "../../../../services/commerce/orders";

const requestSchema = z
  .object({
    handle: z.string().min(1).max(2_048),
  })
  .strict();

export async function POST(request: Request): Promise<Response> {
  try {
    const auth = await authenticateCommerceRequest(request, true);
    if ("response" in auth) return auth.response;

    const rate = await consumeRateLimit(auth.database, auth.user.id, {
      action: "chat-order-approval",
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

    const input = await parseJson(request, requestSchema);
    let approval: ReturnType<typeof openChatOrderApprovalHandle>;
    try {
      approval = openChatOrderApprovalHandle(input.handle, auth.user.id);
    } catch (error) {
      if (error instanceof ChatOrderApprovalConfigurationError) {
        return jsonError(
          503,
          "ORDER_APPROVAL_UNAVAILABLE",
          "Order approval is temporarily unavailable.",
        );
      }
      if (error instanceof InvalidChatOrderApprovalError) {
        return jsonError(
          409,
          "INVALID_APPROVAL",
          "This order approval is invalid or expired. Request a new preview.",
        );
      }
      throw error;
    }

    if (approval.step === "high_value") {
      if (approval.total === undefined) {
        return jsonError(
          409,
          "INVALID_APPROVAL",
          "This high-value approval is invalid or expired. Request a new preview.",
        );
      }
      await approveHighValueOrderConfirmation(
        auth.user.id,
        approval.confirmationId,
        auth.database,
        new Date(),
        approval.total,
      );
    } else {
      const approvalState = await approveOrderConfirmation(
        auth.user.id,
        approval.confirmationId,
        auth.database,
      );
      if (approvalState.requiresHighValueApproval) {
        return Response.json(
          {
            approvalRequired: "high_value",
            total: approvalState.total,
            handle: createChatHighValueApprovalHandle(
              auth.user.id,
              approval.confirmationId,
              approvalState.total,
              approvalState.expiresAt,
            ),
          },
          { status: 202, headers: { "Cache-Control": "no-store" } },
        );
      }
    }

    const order = await placeOrder(
      auth.user.id,
      approval.confirmationId,
      auth.database,
    );

    return Response.json(
      {
        order: {
          order_id: order.id,
          order_number: order.orderNumber,
          status: order.status,
          subtotal: order.subtotal,
          total: order.total,
          estimated_delivery_minutes: order.estimatedDeliveryMinutes,
          placed_at: order.placedAt,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
