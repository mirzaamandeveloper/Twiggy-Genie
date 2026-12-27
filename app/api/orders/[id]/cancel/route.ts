import { authenticateCommerceRequest } from "../../../../../lib/server/commerce-auth";
import { errorResponse, jsonError } from "../../../../../lib/server/http";
import { cancelOrder } from "../../../../../services/commerce/orders";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const auth = await authenticateCommerceRequest(request, true);
    if ("response" in auth) return auth.response;
    const { id } = await context.params;
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) &&
      !/^TG-[A-F0-9]{32}$/i.test(id)
    ) {
      return jsonError(400, "INVALID_ORDER_ID", "Order ID or number is invalid.");
    }
    const order = await cancelOrder(auth.user.id, id, auth.database);
    return Response.json(
      { order },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
