import {
  getMcpSecurityConfig,
  type McpSecurityConfig,
} from "../../lib/server/mcp-security";

export const DEFAULT_MCP_SESSION_MAX_COUNT = 128;
export const DEFAULT_MCP_SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1_000;

export interface McpServiceConfig {
  security: McpSecurityConfig;
  maxSessions: number;
  idleTimeoutMs: number;
}

function boundedInteger(
  name: string,
  value: string | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value)) {
    throw new Error(`${name} must be a whole number.`);
  }

  const parsed = Number(value);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < minimum ||
    parsed > maximum
  ) {
    throw new Error(`${name} is outside the supported range.`);
  }
  return parsed;
}

export function getMcpServiceConfig(
  environment: NodeJS.ProcessEnv = process.env,
): McpServiceConfig {
  if (!environment.MCP_ALLOWED_HOSTS?.trim()) {
    throw new Error("MCP_ALLOWED_HOSTS must be explicitly configured.");
  }
  if (!environment.MCP_ALLOWED_ORIGINS?.trim()) {
    throw new Error("MCP_ALLOWED_ORIGINS must be explicitly configured.");
  }

  const security = getMcpSecurityConfig(environment);
  if (
    security.allowedHostnames.length === 0 ||
    security.allowedOrigins.length === 0 ||
    security.allowedOrigins.includes("*")
  ) {
    throw new Error("MCP host and exact origin allowlists must not be empty or wildcard.");
  }

  return {
    security,
    maxSessions: boundedInteger(
      "MCP_SESSION_MAX_COUNT",
      environment.MCP_SESSION_MAX_COUNT,
      DEFAULT_MCP_SESSION_MAX_COUNT,
      1,
      10_000,
    ),
    idleTimeoutMs: boundedInteger(
      "MCP_SESSION_IDLE_TIMEOUT_MS",
      environment.MCP_SESSION_IDLE_TIMEOUT_MS,
      DEFAULT_MCP_SESSION_IDLE_TIMEOUT_MS,
      1_000,
      24 * 60 * 60 * 1_000,
    ),
  };
}
