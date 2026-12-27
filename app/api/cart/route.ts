import { authenticateCommerceRequest } from "../../../lib/server/commerce-auth";
import { errorResponse } from "../../../lib/server/http";
import { clearCart, getCurrentCart } from "../../../services/commerce/cart";

export async function GET(request: Request): Promise<Response> {
  try {
    const auth = await authenticateCommerceRequest(request);
    if ("response" in auth) return auth.response;
    const cart = await getCurrentCart(auth.user.id, auth.database);
    return Response.json(
      { cart },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const auth = await authenticateCommerceRequest(request, true);
    if ("response" in auth) return auth.response;
    const cart = await clearCart(auth.user.id, auth.database);
    return Response.json(
      { cart },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
