import {
  hostHeaderValidationResponse,
  localhostAllowedHostnames,
  originValidationResponse,
} from "@modelcontextprotocol/server";
import { z } from "zod/v4";

export interface McpSecurityConfig {
  allowedHostnames: string[];
  allowedOriginHostnames: string[];
  allowedOrigins: string[];
}

const originUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2_048)
  .transform((value, context) => {
    try {
      const url = new URL(value);
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.pathname !== "/" ||
        url.search ||
        url.hash
      ) {
        context.addIssue({
          code: "custom",
          message: "Origin must be an HTTP(S) origin without credentials or a path",
        });
        return z.NEVER;
      }
      return url.origin;
    } catch {
      context.addIssue({
        code: "custom",
        message: "Origin must be a valid HTTP(S) origin",
      });
      return z.NEVER;
    }
  });

function parseList(
  name: "MCP_ALLOWED_HOSTS" | "MCP_ALLOWED_ORIGINS",
  value: string,
  schema: z.ZodType<string>,
): string[] {
  const entries = value.split(",").map((entry) => entry.trim());
  if (entries.some((entry) => entry.length === 0)) {
    throw new Error(`${name} must be a comma-separated list without empty entries`);
  }

  const parsed = entries.map((entry) => schema.safeParse(entry));
  if (parsed.some((entry) => !entry.success)) {
    throw new Error(`${name} contains an invalid entry`);
  }
  return [
    ...new Set(
      parsed.flatMap((entry) => (entry.success ? [entry.data] : [])),
    ),
  ];
}

const hostnameSchema = z
  .string()
  .min(1)
  .max(253)
  .transform((value, context) => {
    try {
      const url = new URL(`http://${value}`);
      if (
        url.username ||
        url.password ||
        url.port ||
        url.pathname !== "/" ||
        url.search ||
        url.hash ||
        url.hostname.toLowerCase() !== value.toLowerCase()
      ) {
        context.addIssue({
          code: "custom",
          message: "Host allowlist entries must be hostnames without ports",
        });
        return z.NEVER;
      }
      return url.hostname.toLowerCase();
    } catch {
      context.addIssue({
        code: "custom",
        message: "Host allowlist entry is invalid",
      });
      return z.NEVER;
    }
  });

function parseOrigin(value: string, name: string): string {
  const result = originUrlSchema.safeParse(value);
  if (!result.success) throw new Error(`${name} must contain valid HTTP(S) origins`);
  return result.data;
}

export function getMcpSecurityConfig(
  environment: NodeJS.ProcessEnv = process.env,
): McpSecurityConfig {
  const appOrigin =
    environment.APP_URL === undefined
      ? undefined
      : parseOrigin(environment.APP_URL, "APP_URL");
  const hostnames =
    environment.MCP_ALLOWED_HOSTS === undefined
      ? appOrigin
        ? [new URL(appOrigin).hostname]
        : environment.NODE_ENV === "production"
          ? []
          : localhostAllowedHostnames()
      : parseList(
          "MCP_ALLOWED_HOSTS",
          environment.MCP_ALLOWED_HOSTS,
          hostnameSchema,
        );
  const origins =
    environment.MCP_ALLOWED_ORIGINS === undefined
      ? appOrigin
        ? [appOrigin]
        : environment.NODE_ENV === "production"
          ? []
          : [
              "http://localhost:3000",
              "http://127.0.0.1:3000",
              "http://[::1]:3000",
            ]
      : parseList(
          "MCP_ALLOWED_ORIGINS",
          environment.MCP_ALLOWED_ORIGINS,
          originUrlSchema,
        );

  if (hostnames.length === 0) {
    throw new Error(
      "Configure MCP_ALLOWED_HOSTS or APP_URL before serving MCP in production",
    );
  }

  return {
    allowedHostnames: hostnames,
    allowedOriginHostnames: [
      ...new Set(origins.map((origin) => new URL(origin).hostname)),
    ],
    allowedOrigins: origins,
  };
}

export function validateMcpRequest(
  request: Request,
  config: McpSecurityConfig,
): Response | null {
  const hostRejection = hostHeaderValidationResponse(
    request,
    config.allowedHostnames,
  );
  if (hostRejection) return hostRejection;

  const originRejection = originValidationResponse(
    request,
    config.allowedOriginHostnames,
  );
  if (originRejection) return originRejection;

  const origin = request.headers.get("origin");
  if (origin && !config.allowedOrigins.includes(origin)) {
    return Response.json(
      { error: { code: "INVALID_ORIGIN", message: "Origin is not allowed." } },
      { status: 403 },
    );
  }
  return null;
}

const allowedMethods = new Set(["GET", "POST", "DELETE"]);
const allowedHeaders = new Set([
  "accept",
  "authorization",
  "content-type",
  "last-event-id",
  "mcp-protocol-version",
  "mcp-session-id",
]);
const allowHeadersValue = [...allowedHeaders].join(", ");

function addVaryOrigin(headers: Headers): void {
  const values = (headers.get("vary") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (!values.some((value) => value.toLowerCase() === "origin")) {
    values.push("Origin");
  }
  headers.set("Vary", values.join(", "));
}

export function withMcpCors(
  request: Request,
  response: Response,
  config: McpSecurityConfig,
): Response {
  const origin = request.headers.get("origin");
  if (!origin || !config.allowedOrigins.includes(origin)) return response;

  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set(
    "Access-Control-Expose-Headers",
    "Mcp-Protocol-Version, Mcp-Session-Id, Www-Authenticate",
  );
  addVaryOrigin(headers);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function mcpOptionsResponse(
  request: Request,
  config: McpSecurityConfig,
): Response {
  const rejection = validateMcpRequest(request, config);
  if (rejection) return rejection;

  const requestedMethod = request.headers.get(
    "access-control-request-method",
  );
  if (requestedMethod && !allowedMethods.has(requestedMethod.toUpperCase())) {
    return new Response(null, { status: 405 });
  }

  const requestedHeaders = (
    request.headers.get("access-control-request-headers") ?? ""
  )
    .split(",")
    .map((header) => header.trim().toLowerCase())
    .filter(Boolean);
  if (requestedHeaders.some((header) => !allowedHeaders.has(header))) {
    return Response.json(
      { error: { code: "INVALID_CORS_HEADERS", message: "Requested headers are not allowed." } },
      { status: 403 },
    );
  }

  const headers = new Headers({
    Allow: "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Cache-Control": "no-store",
  });
  if (request.headers.get("origin")) {
    headers.set("Access-Control-Allow-Origin", request.headers.get("origin") ?? "");
    headers.set("Access-Control-Allow-Headers", allowHeadersValue);
    headers.set("Access-Control-Max-Age", "600");
    addVaryOrigin(headers);
  }
  return new Response(null, { status: 204, headers });
}
