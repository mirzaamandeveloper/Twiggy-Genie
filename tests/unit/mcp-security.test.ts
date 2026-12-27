import { describe, expect, it } from "vitest";
import {
  getMcpSecurityConfig,
  mcpOptionsResponse,
  validateMcpRequest,
} from "../../lib/server/mcp-security";

function securityConfig() {
  return {
    allowedHostnames: ["twiggy.example"],
    allowedOriginHostnames: ["twiggy.example"],
    allowedOrigins: ["https://twiggy.example"],
  };
}

function request(
  url = "https://twiggy.example/mcp",
  headers: Record<string, string> = {},
): Request {
  return new Request(url, {
    headers: { host: new URL(url).host, ...headers },
  });
}

describe("MCP host, origin, and CORS protection", () => {
  it("rejects a spoofed Host even when forwarded host headers claim an allowed value", () => {
    const rejection = validateMcpRequest(
      request("https://twiggy.example/mcp", {
        host: "attacker.example",
        "x-forwarded-host": "twiggy.example",
      }),
      securityConfig(),
    );

    expect(rejection).not.toBeNull();
  });

  it("ignores forwarded host headers and permits native clients without Origin", () => {
    expect(
      validateMcpRequest(
        request("https://twiggy.example/mcp", {
          "x-forwarded-host": "attacker.example",
        }),
        securityConfig(),
      ),
    ).toBeNull();
  });

  it("allows only exact configured browser origins", () => {
    expect(
      validateMcpRequest(
        request("https://twiggy.example/mcp", {
          origin: "https://twiggy.example",
        }),
        securityConfig(),
      ),
    ).toBeNull();

    expect(
      validateMcpRequest(
        request("https://twiggy.example/mcp", {
          origin: "https://attacker.example",
        }),
        securityConfig(),
      )?.status,
    ).toBe(403);
    expect(
      validateMcpRequest(
        request("https://twiggy.example/mcp", {
          origin: "https://twiggy.example.evil.test",
        }),
        securityConfig(),
      ),
    ).not.toBeNull();
  });

  it("requires explicit production host allowlists and validates configured origins", () => {
    expect(() =>
      getMcpSecurityConfig({ NODE_ENV: "production" }),
    ).toThrow(/MCP_ALLOWED_HOSTS or APP_URL/);
    expect(() =>
      getMcpSecurityConfig({
        NODE_ENV: "production",
        MCP_ALLOWED_HOSTS: "twiggy.example:443",
      }),
    ).toThrow(/invalid entry/);
    expect(() =>
      getMcpSecurityConfig({
        NODE_ENV: "production",
        MCP_ALLOWED_HOSTS: "twiggy.example",
        MCP_ALLOWED_ORIGINS: "https://twiggy.example/path",
      }),
    ).toThrow(/MCP_ALLOWED_ORIGINS contains an invalid entry/);
  });

  it("allows only the MCP CORS methods and headers during preflight", async () => {
    const config = securityConfig();
    const accepted = mcpOptionsResponse(
      request("https://twiggy.example/mcp", {
        origin: "https://twiggy.example",
        "access-control-request-method": "POST",
        "access-control-request-headers":
          "authorization, content-type, mcp-protocol-version",
      }),
      config,
    );
    expect(accepted.status).toBe(204);
    expect(accepted.headers.get("access-control-allow-origin")).toBe(
      "https://twiggy.example",
    );
    expect(accepted.headers.get("access-control-allow-headers")).toContain(
      "authorization",
    );

    expect(
      mcpOptionsResponse(
        request("https://twiggy.example/mcp", {
          origin: "https://twiggy.example",
          "access-control-request-method": "PUT",
        }),
        config,
      ).status,
    ).toBe(405);
    expect(
      mcpOptionsResponse(
        request("https://twiggy.example/mcp", {
          origin: "https://twiggy.example",
          "access-control-request-method": "POST",
          "access-control-request-headers": "x-untrusted-header",
        }),
        config,
      ).status,
    ).toBe(403);
  });
});
