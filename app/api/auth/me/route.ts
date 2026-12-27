import { getDb } from "../../../../db/client";
import { errorResponse, jsonError } from "../../../../lib/server/http";
import { getSessionUser } from "../../../../lib/server/sessions";
import { getUserProfile } from "../../../../services/profile";

export async function GET(request: Request): Promise<Response> {
  try {
    const database = getDb();
    const user = await getSessionUser(request, database);
    if (!user) {
      return jsonError(401, "UNAUTHENTICATED", "Sign in to continue.");
    }
    const profile = await getUserProfile(user.id, database);
    return Response.json({ user, profile });
  } catch (error) {
    return errorResponse(error);
  }
}
