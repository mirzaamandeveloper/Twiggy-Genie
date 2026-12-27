import { getDb } from "../../../../db/client";
import { errorResponse, jsonError } from "../../../../lib/server/http";
import { sameOriginError } from "../../../../lib/server/csrf";
import { getSessionUser } from "../../../../lib/server/sessions";
import { createMcpToken, revokeMcpTokens } from "../../../../services/auth";

export async function POST(request: Request): Promise<Response> {
  try {
    const originError = sameOriginError(request);
    if (originError) return originError;

    const database = getDb();
    const user = await getSessionUser(request, database);
    if (!user) {
      return jsonError(401, "UNAUTHENTICATED", "Sign in to continue.");
    }
    const token = await createMcpToken(user.id, database);
    return Response.json(
      { token },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const originError = sameOriginError(request);
    if (originError) return originError;

    const database = getDb();
    const user = await getSessionUser(request, database);
    if (!user) {
      return jsonError(401, "UNAUTHENTICATED", "Sign in to continue.");
    }
    await revokeMcpTokens(user.id, database);
    return new Response(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
