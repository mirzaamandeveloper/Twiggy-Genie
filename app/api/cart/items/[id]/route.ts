import { authenticateCommerceRequest } from "../../../../../lib/server/commerce-auth";
import { updateCartItemSchema } from "../../../../../lib/server/commerce-validation";
import { errorResponse, jsonError, parseJson } from "../../../../../lib/server/http";
import { removeCartItem, updateCartItem } from "../../../../../services/commerce/cart";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const auth = await authenticateCommerceRequest(request, true);
    if ("response" in auth) return auth.response;
    const { id } = await context.params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      return jsonError(400, "INVALID_CART_ITEM_ID", "Cart item ID is invalid.");
    }
    const input = await parseJson(request, updateCartItemSchema);
    const cart = await updateCartItem(auth.user.id, id, input, auth.database);
    return Response.json(
      { cart },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const auth = await authenticateCommerceRequest(request, true);
    if ("response" in auth) return auth.response;
    const { id } = await context.params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      return jsonError(400, "INVALID_CART_ITEM_ID", "Cart item ID is invalid.");
    }
    const cart = await removeCartItem(auth.user.id, id, auth.database);
    return Response.json(
      { cart },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
