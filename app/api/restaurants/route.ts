import { errorResponse } from "../../../lib/server/http";
import { parseRestaurantSearchQuery } from "../../../lib/server/commerce-validation";
import { getDb } from "../../../db/client";
import { searchRestaurants } from "../../../services/commerce/restaurants";

export async function GET(request: Request): Promise<Response> {
  try {
    const input = parseRestaurantSearchQuery(new URL(request.url).searchParams);
    const result = await searchRestaurants(input, getDb());
    return Response.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
