import { getDb } from "../../../../db/client";
import { errorResponse } from "../../../../lib/server/http";
import { sameOriginError } from "../../../../lib/server/csrf";
import {
  getSessionUser,
  revokeSession,
  sessionCookie,
} from "../../../../lib/server/sessions";

export async function POST(request: Request): Promise<Response> {
  try {
    const originError = sameOriginError(request);
    if (originError) return originError;

    const database = getDb();
    const user = await getSessionUser(request, database);
    if (user) await revokeSession(request, user.id, database);

    const expiredCookie = sessionCookie("", 0);
    return Response.json(
      { loggedOut: true },
      { headers: { "Set-Cookie": expiredCookie } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
