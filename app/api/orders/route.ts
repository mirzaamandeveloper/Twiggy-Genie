import { authenticateCommerceRequest } from "../../../lib/server/commerce-auth";
import {
  parsePaginationQuery,
  placeOrderSchema,
} from "../../../lib/server/commerce-validation";
import { errorResponse, parseJson } from "../../../lib/server/http";
import {
  listOrders,
  placeOrder,
} from "../../../services/commerce/orders";

export async function GET(request: Request): Promise<Response> {
  try {
    const auth = await authenticateCommerceRequest(request);
    if ("response" in auth) return auth.response;
    const pagination = parsePaginationQuery(new URL(request.url).searchParams);
    const result = await listOrders(auth.user.id, pagination, auth.database);
    return Response.json(
      result,
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const auth = await authenticateCommerceRequest(request, true);
    if ("response" in auth) return auth.response;
    const input = await parseJson(request, placeOrderSchema);
    const order = await placeOrder(
      auth.user.id,
      input.confirmationId,
      auth.database,
    );
    return Response.json(
      { order },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
