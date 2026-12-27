import { getDb } from "../../../db/client";
import { errorResponse, jsonError, parseJson } from "../../../lib/server/http";
import { sameOriginError } from "../../../lib/server/csrf";
import { getSessionUser } from "../../../lib/server/sessions";
import { profileUpdateSchema } from "../../../lib/server/validation";
import { getUserProfile, updateUserProfile } from "../../../services/profile";

export async function GET(request: Request): Promise<Response> {
  try {
    const database = getDb();
    const user = await getSessionUser(request, database);
    if (!user) {
      return jsonError(401, "UNAUTHENTICATED", "Sign in to continue.");
    }
    const profile = await getUserProfile(user.id, database);
    if (!profile) return jsonError(404, "PROFILE_NOT_FOUND", "Profile not found.");
    return Response.json({ profile });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const originError = sameOriginError(request);
    if (originError) return originError;

    const database = getDb();
    const user = await getSessionUser(request, database);
    if (!user) {
      return jsonError(401, "UNAUTHENTICATED", "Sign in to continue.");
    }
    const input = await parseJson(request, profileUpdateSchema);
    const profile = await updateUserProfile(user.id, input, database);
    if (!profile) return jsonError(404, "PROFILE_NOT_FOUND", "Profile not found.");
    return Response.json({ profile });
  } catch (error) {
    return errorResponse(error);
  }
}
