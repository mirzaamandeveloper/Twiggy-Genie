import { authenticateCommerceRequest } from "../../../../lib/server/commerce-auth";
import { errorResponse } from "../../../../lib/server/http";
import { previewOrder } from "../../../../services/commerce/orders";

export async function POST(request: Request): Promise<Response> {
  try {
    const auth = await authenticateCommerceRequest(request, true);
    if ("response" in auth) return auth.response;
    const preview = await previewOrder(auth.user.id, auth.database);
    return Response.json(
      { preview },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
