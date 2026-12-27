import {
  OAuthError,
  OAuthErrorCode,
  requireBearerAuth,
  type OAuthTokenVerifier,
} from "@modelcontextprotocol/server";
import { safeErrorSummary } from "./errors";
import { resolveMcpToken } from "../../services/auth";

const verifier: OAuthTokenVerifier = {
  async verifyAccessToken(token) {
    let user: Awaited<ReturnType<typeof resolveMcpToken>>;
    try {
      user = await resolveMcpToken(token);
    } catch (error) {
      console.error(
        `MCP bearer verification failed (${safeErrorSummary(error)}).`,
      );
      throw new OAuthError(
        OAuthErrorCode.ServerError,
        "Token verification is temporarily unavailable.",
      );
    }

    if (!user) {
      throw new OAuthError(
        OAuthErrorCode.InvalidToken,
        "The bearer token is invalid, expired, or revoked.",
      );
    }

    return {
      token,
      clientId: user.id,
      scopes: ["mcp"],
      expiresAt: Math.floor(user.expiresAt.getTime() / 1_000),
    };
  },
};

export const requireTwiggyMcpBearer = requireBearerAuth({
  verifier,
  requiredScopes: ["mcp"],
});
