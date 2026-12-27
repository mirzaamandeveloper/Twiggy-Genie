import { getDb } from "../../../../../db/client";
import { parseMenuFilterQuery } from "../../../../../lib/server/commerce-validation";
import { errorResponse, jsonError } from "../../../../../lib/server/http";
import { getRestaurantMenu } from "../../../../../services/commerce/menu";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await context.params;
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(id)) {
      return jsonError(400, "INVALID_RESTAURANT_ID", "Restaurant ID is invalid.");
    }
    const input = parseMenuFilterQuery(new URL(request.url).searchParams);
    const result = await getRestaurantMenu(id, input, getDb());
    return Response.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
