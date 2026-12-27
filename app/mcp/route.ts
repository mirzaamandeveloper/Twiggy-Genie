import { createMcpHandler } from "@modelcontextprotocol/server";
import { jsonError } from "../../lib/server/http";
import { safeErrorSummary } from "../../lib/server/errors";
import { requireTwiggyMcpBearer } from "../../lib/server/mcp-auth";
import {
  getMcpSecurityConfig,
  mcpOptionsResponse,
  validateMcpRequest,
  withMcpCors,
} from "../../lib/server/mcp-security";
import { createTwiggyMcpServer } from "../../lib/server/mcp-tools";

const handler = createMcpHandler(createTwiggyMcpServer);

async function handleMcpRequest(request: Request): Promise<Response> {
  let security;
  try {
    security = getMcpSecurityConfig();
  } catch (error) {
    console.error(`MCP security configuration failed (${safeErrorSummary(error)}).`);
    return jsonError(
      503,
      "MCP_SECURITY_CONFIGURATION_INVALID",
      "The MCP endpoint is not configured to accept requests.",
    );
  }

  const rejection = validateMcpRequest(request, security);
  if (rejection) return rejection;

  const authInfo = await requireTwiggyMcpBearer(request);
  if (authInfo instanceof Response) {
    return withMcpCors(request, authInfo, security);
  }

  try {
    const response = await handler.fetch(request, { authInfo });
    return withMcpCors(request, response, security);
  } catch (error) {
    console.error(`MCP request failed (${safeErrorSummary(error)}).`);
    return jsonError(
      500,
      "MCP_REQUEST_FAILED",
      "The MCP request could not be completed.",
    );
  }
}

export const GET = handleMcpRequest;
export const POST = handleMcpRequest;
export const DELETE = handleMcpRequest;
export async function OPTIONS(request: Request): Promise<Response> {
  let security;
  try {
    security = getMcpSecurityConfig();
  } catch (error) {
    console.error(`MCP security configuration failed (${safeErrorSummary(error)}).`);
    return jsonError(
      503,
      "MCP_SECURITY_CONFIGURATION_INVALID",
      "The MCP endpoint is not configured to accept requests.",
    );
  }
  return mcpOptionsResponse(request, security);
}
