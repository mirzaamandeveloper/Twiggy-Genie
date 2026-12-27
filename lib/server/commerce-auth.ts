import { getDb, type Database } from "../../db/client";
import { sameOriginError } from "./csrf";
import { jsonError } from "./http";
import { getSessionUser } from "./sessions";

export type CommerceAuthResult =
  | { user: { id: string; email: string }; database: Database }
  | { response: Response };

export async function authenticateCommerceRequest(
  request: Request,
  requireSameOrigin = false,
): Promise<CommerceAuthResult> {
  if (requireSameOrigin) {
    const originError = sameOriginError(request);
    if (originError) return { response: originError };
  }

  const database = getDb();
  const user = await getSessionUser(request, database);
  if (!user) {
    return {
      response: jsonError(401, "UNAUTHENTICATED", "Sign in to continue."),
    };
  }
  return { user, database };
}
