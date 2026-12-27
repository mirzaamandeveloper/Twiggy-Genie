import { getDb } from "../../../../db/client";
import { errorResponse, jsonError } from "../../../../lib/server/http";
import { getRestaurant } from "../../../../services/commerce/restaurants";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await context.params;
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(id)) {
      return jsonError(400, "INVALID_RESTAURANT_ID", "Restaurant ID is invalid.");
    }
    const restaurant = await getRestaurant(id, getDb());
    if (!restaurant) {
      return jsonError(404, "RESTAURANT_NOT_FOUND", "Restaurant not found.");
    }
    return Response.json({ restaurant });
  } catch (error) {
    return errorResponse(error);
  }
}
