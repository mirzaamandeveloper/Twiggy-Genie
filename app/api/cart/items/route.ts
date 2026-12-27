import { authenticateCommerceRequest } from "../../../../lib/server/commerce-auth";
import { addCartItemSchema } from "../../../../lib/server/commerce-validation";
import { errorResponse, parseJson } from "../../../../lib/server/http";
import { addCartItem } from "../../../../services/commerce/cart";

export async function POST(request: Request): Promise<Response> {
  try {
    const auth = await authenticateCommerceRequest(request, true);
    if ("response" in auth) return auth.response;
    const input = await parseJson(request, addCartItemSchema);
    const cart = await addCartItem(auth.user.id, input, auth.database);
    return Response.json(
      { cart },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
