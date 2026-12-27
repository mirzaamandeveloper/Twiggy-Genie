import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import {
  McpServer,
  type AuthInfo,
  type McpServerFactory,
} from "@modelcontextprotocol/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createTwiggyMcpServer } from "../../lib/server/mcp-tools";
import type { McpSecurityConfig } from "../../lib/server/mcp-security";
import { getMcpServiceConfig } from "../../services/mcp-service/config";
import { handleStandaloneHttpRequest } from "../../services/mcp-service/http-router";
import { McpSessionService } from "../../services/mcp-service/session-manager";

const commerceMocks = vi.hoisted(() => ({
  cancelOrder: vi.fn(),
  getOrder: vi.fn(),
  getOrderConfirmationForApproval: vi.fn(),
  placeOrder: vi.fn(),
  previewOrder: vi.fn(),
  recordOrderConfirmationApprovals: vi.fn(),
}));

vi.mock("../../db/client", () => ({
  getDb: vi.fn(() => ({})),
}));

vi.mock("../../services/commerce/orders", () => ({
  HIGH_VALUE_ORDER_THRESHOLD: 2_000,
  ORDER_CONFIRMATION_LIFETIME_MS: 5 * 60 * 1_000,
  ...commerceMocks,
}));

const LEGACY_PROTOCOL_VERSION = "2025-11-25";
const aliceId = "d57064e3-8aee-4123-9b49-e349a5aa7a0b";
const bobId = "95a6355b-d7d2-46e1-9bc2-41f91eb058c7";
const validTokens = new Map([
  ["alice-test-token", aliceId],
  ["bob-test-token", bobId],
]);
const security: McpSecurityConfig = {
  allowedHostnames: ["localhost"],
  allowedOriginHostnames: ["localhost"],
  allowedOrigins: ["http://localhost:3000"],
};

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
}

function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((complete) => {
    resolve = complete;
  });
  return { promise, resolve: () => resolve() };
}

function request(
  method: string,
  token = "alice-test-token",
  body?: unknown,
  sessionId?: string,
  protocolVersion?: string,
): Request {
  const headers = new Headers({
    host: "localhost:3001",
    accept: "application/json, text/event-stream",
  });
  if (token) headers.set("authorization", `Bearer ${token}`);
  if (body !== undefined) {
    headers.set("content-type", "application/json");
  }
  if (sessionId !== undefined) {
    headers.set("mcp-session-id", sessionId);
  }
  if (protocolVersion !== undefined) {
    headers.set("mcp-protocol-version", protocolVersion);
  }
  if (method === "GET") headers.set("accept", "text/event-stream");

  return new Request("http://localhost:3001/mcp", {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function initializeMessage(capabilities: Record<string, unknown> = {}) {
  return {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: LEGACY_PROTOCOL_VERSION,
      capabilities,
      clientInfo: { name: "Twiggy unit test", version: "1.0.0" },
    },
  };
}

function rpcRequest(
  id: number,
  method: string,
  params: Record<string, unknown> = {},
) {
  return { jsonrpc: "2.0", id, method, params };
}

async function responseMessage(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  const eventData = text
    .replace(/\r\n/g, "\n")
    .split("\n\n")
    .flatMap((event) =>
      event
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim()),
    )
    .find(Boolean);
  const json = eventData ?? text;
  if (!json) throw new Error("Expected an MCP JSON-RPC response.");
  return JSON.parse(json) as Record<string, unknown>;
}

async function initializeSession(
  service: McpSessionService,
  token = "alice-test-token",
  capabilities: Record<string, unknown> = {},
): Promise<string> {
  const initialized = await service.handle(
    request("POST", token, initializeMessage(capabilities)),
  );
  await initialized.arrayBuffer();
  expect(initialized.status).toBe(200);
  const sessionId = initialized.headers.get("mcp-session-id");
  expect(sessionId).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  );
  if (!sessionId) throw new Error("SDK did not return an MCP session ID.");

  const notification = await service.handle(
    request(
      "POST",
      token,
      { jsonrpc: "2.0", method: "notifications/initialized" },
      sessionId,
      LEGACY_PROTOCOL_VERSION,
    ),
  );
  await notification.arrayBuffer();
  expect(notification.status).toBe(202);
  return sessionId;
}

function authInfo(clientId: string, token: string): AuthInfo {
  return {
    token,
    clientId,
    scopes: ["mcp"],
    expiresAt: Math.floor(Date.now() / 1_000) + 60,
  };
}

function createAuthenticator(): (request: Request) => Promise<AuthInfo | Response> {
  return async (incoming) => {
    const authorization = incoming.headers.get("authorization");
    const match = authorization?.match(/^Bearer (.+)$/i);
    const token = match?.[1];
    const clientId = token ? validTokens.get(token) : undefined;
    if (!token || !clientId) {
      return Response.json(
        { error: { code: "UNAUTHENTICATED" } },
        { status: 401 },
      );
    }
    return authInfo(clientId, token);
  };
}

function createFixtureFactory(options?: {
  started?: Deferred;
  release?: Deferred;
  factoryCalls?: Array<{ era: string; clientId: string | undefined }>;
}): McpServerFactory {
  return ({ era, authInfo: contextAuthInfo }) => {
    options?.factoryCalls?.push({
      era,
      clientId: contextAuthInfo?.clientId,
    });
    const server = new McpServer({ name: "MCP test", version: "1.0.0" });
    server.registerTool("ping", { inputSchema: z.object({}) }, async () => ({
      content: [{ type: "text" as const, text: "pong" }],
    }));
    server.registerTool(
      "elicitation_probe",
      { inputSchema: z.object({}) },
      async (_input, extra) => {
        const result = await extra.mcpReq.elicitInput({
          message: "Approve this test action?",
          requestedSchema: {
            type: "object",
            properties: {
              approve: { type: "boolean", title: "Approve" },
            },
            required: ["approve"],
            additionalProperties: false,
          },
        });
        return {
          content: [{ type: "text" as const, text: JSON.stringify(result) }],
        };
      },
    );
    server.registerTool("wait",     { inputSchema: z.object({}) }, async () => {
      options?.started?.resolve();
      await options?.release?.promise;
      return { content: [{ type: "text" as const, text: "finished" }] };
    });
    return server;
  };
}

function createService(options: {
  factory?: McpServerFactory;
  maxSessions?: number;
  idleTimeoutMs?: number;
  now?: () => number;
} = {}): McpSessionService {
  return new McpSessionService({
    security,
    authenticate: createAuthenticator(),
    serverFactory: options.factory ?? createFixtureFactory(),
    maxSessions: options.maxSessions,
    idleTimeoutMs: options.idleTimeoutMs,
    now: options.now,
  });
}

class SseJsonRpcReader {
  private buffered = "";
  private readonly decoder = new TextDecoder();

  constructor(private readonly reader: ReadableStreamDefaultReader<Uint8Array>) {}

  async next(method: string): Promise<Record<string, unknown>> {
    const timeout = setTimeout(() => {
      void this.reader.cancel();
    }, 5_000);
    try {
      for (;;) {
        const separator = this.buffered.indexOf("\n\n");
        if (separator >= 0) {
          const block = this.buffered.slice(0, separator);
          this.buffered = this.buffered.slice(separator + 2);
          const data = block
            .split("\n")
            .find((line) => line.startsWith("data:"))
            ?.slice(5)
            .trim();
          if (!data) continue;
          const message = JSON.parse(data) as Record<string, unknown>;
          if (message.method === method) return message;
          continue;
        }

        const { done, value } = await this.reader.read();
        if (done) throw new Error("The MCP event stream closed unexpectedly.");
        this.buffered += this.decoder.decode(value, { stream: true });
        this.buffered = this.buffered.replace(/\r\n/g, "\n");
      }
    } finally {
      clearTimeout(timeout);
    }
  }
}

async function openEventStream(
  service: McpSessionService,
  sessionId: string,
): Promise<{ stream: SseJsonRpcReader; cancel: () => Promise<void> }> {
  const response = await service.handle(
    request(
      "GET",
      "alice-test-token",
      undefined,
      sessionId,
      LEGACY_PROTOCOL_VERSION,
    ),
  );
  expect(response.status).toBe(200);
  if (!response.body) throw new Error("Expected an MCP event stream.");
  const reader = response.body.getReader();
  return {
    stream: new SseJsonRpcReader(reader),
    cancel: () => reader.cancel(),
  };
}

async function sendElicitationResponse(
  service: McpSessionService,
  sessionId: string,
  requestId: unknown,
  result: unknown,
): Promise<void> {
  const response = await service.handle(
    request(
      "POST",
      "alice-test-token",
      { jsonrpc: "2.0", id: requestId, result },
      sessionId,
      LEGACY_PROTOCOL_VERSION,
    ),
  );
  await response.arrayBuffer();
  expect(response.status).toBe(202);
}

const services: McpSessionService[] = [];

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.close()));
  vi.clearAllMocks();
});

describe("standalone stateful MCP service", () => {
  it("returns a healthy response from GET /healthz", async () => {
    const service = createService();
    services.push(service);

    const response = await handleStandaloneHttpRequest(
      new Request("http://localhost:3001/healthz", { method: "GET" }),
      service,
    );

    expect(response.status).toBe(200);
  });

  it("returns valid JSON from GET /healthz", async () => {
    const service = createService();
    services.push(service);

    const response = await handleStandaloneHttpRequest(
      new Request("http://localhost:3001/healthz", { method: "GET" }),
      service,
    );

    await expect(response.json()).resolves.toEqual({ ok: true });
  });

  it("does not require authentication for GET /healthz", async () => {
    const service = createService();
    services.push(service);

    const response = await handleStandaloneHttpRequest(
      new Request("http://localhost:3001/healthz", { method: "GET" }),
      service,
    );

    expect(response.status).toBe(200);
    expect(service.sessionCount).toBe(0);
  });

  it("keeps MCP authentication behavior unchanged", async () => {
    const service = createService();
    services.push(service);

    const response = await handleStandaloneHttpRequest(
      request("POST", "", initializeMessage()),
      service,
    );

    expect(response.status).toBe(401);
    expect(service.sessionCount).toBe(0);
  });

  it("initializes and reuses one server for a legacy session", async () => {
    const factoryCalls: Array<{ era: string; clientId: string | undefined }> = [];
    const service = createService({
      factory: createFixtureFactory({ factoryCalls }),
    });
    services.push(service);

    const sessionId = await initializeSession(service, "alice-test-token", {
      elicitation: {},
    });
    const response = await service.handle(
      request(
        "POST",
        "alice-test-token",
        rpcRequest(2, "tools/list"),
        sessionId,
        LEGACY_PROTOCOL_VERSION,
      ),
    );
    const message = await responseMessage(response);
    const result = message.result as { tools: Array<{ name: string }> };

    expect(result.tools.map((tool) => tool.name).sort()).toEqual([
      "elicitation_probe",
      "ping",
      "wait",
    ]);
    expect(factoryCalls).toEqual([{ era: "legacy", clientId: aliceId }]);
  });

  it("uses the SDK modern per-request handler without creating a legacy session", async () => {
    const factoryCalls: Array<{ era: string; clientId: string | undefined }> = [];
    const service = createService({
      factory: createFixtureFactory({ factoryCalls }),
    });
    services.push(service);
    const transport = new StreamableHTTPClientTransport(
      new URL("http://localhost:3001/mcp"),
      {
        authProvider: { token: async () => "alice-test-token" },
        requestInit: {
          headers: { Origin: "http://localhost:3000" },
        },
        fetch: async (input, init) => {
          const headers = new Headers(init?.headers);
          headers.set(
            "host",
            new URL(input instanceof Request ? input.url : input).host,
          );
          return service.handle(new Request(input, { ...init, headers }));
        },
      },
    );
    const client = new Client(
      { name: "modern unit test", version: "1.0.0" },
      { versionNegotiation: { mode: "auto" } },
    );

    try {
      await client.connect(transport);
      const tools = await client.listTools();
      expect(tools.tools.map((tool) => tool.name).sort()).toEqual([
        "elicitation_probe",
        "ping",
        "wait",
      ]);
      expect(factoryCalls.length).toBeGreaterThan(0);
      expect(factoryCalls.every((call) => call.era === "modern")).toBe(true);
      expect(factoryCalls.every((call) => call.clientId === aliceId)).toBe(true);
      expect(service.sessionCount).toBe(0);
    } finally {
      await client.close();
    }
  });

  it("preserves elicitation capability and sends a legacy form request", async () => {
    const service = createService();
    services.push(service);
    const sessionId = await initializeSession(service, "alice-test-token", {
      elicitation: {},
    });
    const eventStream = await openEventStream(service, sessionId);
    const callPromise = service.handle(
      request(
        "POST",
        "alice-test-token",
        rpcRequest(3, "tools/call", {
          name: "elicitation_probe",
          arguments: {},
        }),
        sessionId,
        LEGACY_PROTOCOL_VERSION,
      ),
    );

    try {
      const approval = await eventStream.stream.next("elicitation/create");
      expect(approval.params).toMatchObject({
        message: "Approve this test action?",
        requestedSchema: {
          type: "object",
          properties: { approve: { type: "boolean", title: "Approve" } },
          required: ["approve"],
          additionalProperties: false,
        },
      });
      await sendElicitationResponse(
        service,
        sessionId,
        approval.id,
        { action: "accept", content: { approve: true } },
      );
      const response = await callPromise;
      const message = await responseMessage(response);
      expect(message.result).toBeDefined();
    } finally {
      await eventStream.cancel();
    }
  });

  it("rejects missing and invalid bearer tokens before creating sessions", async () => {
    const service = createService();
    services.push(service);
    const missing = await service.handle(
      request("POST", "", initializeMessage()),
    );
    const invalid = await service.handle(
      request("POST", "not-a-valid-token", initializeMessage()),
    );

    expect(missing.status).toBe(401);
    expect(invalid.status).toBe(401);
    expect(service.sessionCount).toBe(0);
  });

  it("rejects a different authenticated user from a bound session", async () => {
    const service = createService();
    services.push(service);
    const sessionId = await initializeSession(service);

    const response = await service.handle(
      request(
        "POST",
        "bob-test-token",
        rpcRequest(2, "tools/list"),
        sessionId,
        LEGACY_PROTOCOL_VERSION,
      ),
    );

    expect(response.status).toBe(403);
    expect(service.sessionCount).toBe(1);
  });

  it("expires idle sessions and closes their server instances", async () => {
    let now = 1_000;
    const service = createService({
      idleTimeoutMs: 1_000,
      now: () => now,
    });
    services.push(service);
    const sessionId = await initializeSession(service);

    now += 1_001;
    await service.sweepIdleSessions();

    expect(service.sessionCount).toBe(0);
    const response = await service.handle(
      request(
        "POST",
        "alice-test-token",
        rpcRequest(2, "tools/list"),
        sessionId,
        LEGACY_PROTOCOL_VERSION,
      ),
    );
    expect(response.status).toBe(404);
  });

  it("handles DELETE cleanup through the SDK and removes the session", async () => {
    const service = createService();
    services.push(service);
    const sessionId = await initializeSession(service);
    const response = await service.handle(
      request(
        "DELETE",
        "alice-test-token",
        undefined,
        sessionId,
        LEGACY_PROTOCOL_VERSION,
      ),
    );

    expect(response.status).toBe(200);
    expect(service.sessionCount).toBe(0);
  });

  it("bounds concurrently initialized sessions", async () => {
    const service = createService({ maxSessions: 1 });
    services.push(service);
    await initializeSession(service);

    const response = await service.handle(
      request("POST", "bob-test-token", initializeMessage()),
    );

    expect(response.status).toBe(503);
    expect(service.sessionCount).toBe(1);
  });

  it("does not register an initialization that overlaps shutdown", async () => {
    const started = deferred();
    const release = deferred();
    const factory: McpServerFactory = async (context) => {
      started.resolve();
      await release.promise;
      return createFixtureFactory()(context);
    };
    const service = createService({ factory });
    services.push(service);

    const initialization = service.handle(
      request("POST", "alice-test-token", initializeMessage()),
    );
    await started.promise;
    const closing = service.close();
    release.resolve();

    const response = await initialization;
    expect(response.status).toBe(503);
    await closing;
    expect(service.sessionCount).toBe(0);
    await expect(service.close()).resolves.toBeUndefined();
  });

  it("requires explicit host and non-wildcard origin allowlists", () => {
    const baseEnvironment: NodeJS.ProcessEnv = {
      MCP_ALLOWED_HOSTS: "mcp.example.test",
      MCP_ALLOWED_ORIGINS: "https://client.example.test",
      NODE_ENV: "production",
    };

    expect(() => getMcpServiceConfig(baseEnvironment)).not.toThrow();
    expect(() =>
      getMcpServiceConfig({
        ...baseEnvironment,
        MCP_ALLOWED_ORIGINS: "*",
      }),
    ).toThrow();
    expect(() =>
      getMcpServiceConfig({
        ...baseEnvironment,
        MCP_ALLOWED_HOSTS: undefined,
      }),
    ).toThrow();
  });

  it("allows concurrent session requests but refuses DELETE during an active call", async () => {
    const started = deferred();
    const release = deferred();
    const service = createService({
      factory: createFixtureFactory({ started, release }),
    });
    services.push(service);
    const sessionId = await initializeSession(service);
    const slowCall = service.handle(
      request(
        "POST",
        "alice-test-token",
        rpcRequest(2, "tools/call", { name: "wait", arguments: {} }),
        sessionId,
        LEGACY_PROTOCOL_VERSION,
      ),
    );
    await started.promise;

    const deleteWhileBusy = await service.handle(
      request(
        "DELETE",
        "alice-test-token",
        undefined,
        sessionId,
        LEGACY_PROTOCOL_VERSION,
      ),
    );
    const concurrentList = await service.handle(
      request(
        "POST",
        "alice-test-token",
        rpcRequest(3, "tools/list"),
        sessionId,
        LEGACY_PROTOCOL_VERSION,
      ),
    );

    expect(deleteWhileBusy.status).toBe(409);
    expect((await responseMessage(concurrentList)).result).toBeDefined();
    release.resolve();
    expect((await responseMessage(await slowCall)).result).toBeDefined();
    expect(service.sessionCount).toBe(1);
  });

  it("rejects malformed, unknown, and duplicate legacy session requests", async () => {
    const service = createService();
    services.push(service);
    const malformed = await service.handle(
      request(
        "POST",
        "alice-test-token",
        rpcRequest(2, "tools/list"),
        "not-a-session-id",
        LEGACY_PROTOCOL_VERSION,
      ),
    );
    const unknown = await service.handle(
      request(
        "POST",
        "alice-test-token",
        rpcRequest(2, "tools/list"),
        "00000000-0000-4000-8000-000000000001",
        LEGACY_PROTOCOL_VERSION,
      ),
    );
    const sessionId = await initializeSession(service);
    const duplicateInitialization = await service.handle(
      request(
        "POST",
        "alice-test-token",
        initializeMessage(),
        sessionId,
        LEGACY_PROTOCOL_VERSION,
      ),
    );

    expect(malformed.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(duplicateInitialization.status).toBe(400);
    await duplicateInitialization.arrayBuffer();
    expect(service.sessionCount).toBe(1);
  });

  it("registers exactly the existing eight Twiggy tools", async () => {
    const service = createService({ factory: createTwiggyMcpServer });
    services.push(service);
    const sessionId = await initializeSession(service);
    const response = await service.handle(
      request(
        "POST",
        "alice-test-token",
        rpcRequest(2, "tools/list"),
        sessionId,
        LEGACY_PROTOCOL_VERSION,
      ),
    );
    const message = await responseMessage(response);
    const result = message.result as { tools: Array<{ name: string }> };

    expect(result.tools.map((tool) => tool.name).sort()).toEqual([
      "add_to_cart",
      "cancel_order",
      "get_menu",
      "place_order",
      "preview_order",
      "search_restaurants",
      "track_order",
      "view_cart",
    ]);
  });

  it("fails closed on declined and invalid order approvals", async () => {
    const service = createService({ factory: createTwiggyMcpServer });
    services.push(service);
    commerceMocks.getOrderConfirmationForApproval.mockResolvedValue({
      confirmationHash: "a".repeat(64),
      cartFingerprint: "b".repeat(64),
      total: 500,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      requiresHighValueApproval: false,
    });
    commerceMocks.recordOrderConfirmationApprovals.mockResolvedValue(undefined);
    commerceMocks.placeOrder.mockResolvedValue({
      id: aliceId,
      orderNumber: "TG-TEST",
      status: "PLACED",
      subtotal: 500,
      total: 500,
      estimatedDeliveryMinutes: 30,
      placedAt: new Date().toISOString(),
    });
    const sessionId = await initializeSession(service, "alice-test-token", {
      elicitation: {},
    });
    const eventStream = await openEventStream(service, sessionId);

    try {
      const declinedCall = service.handle(
        request(
          "POST",
          "alice-test-token",
          rpcRequest(2, "tools/call", {
            name: "place_order",
            arguments: { confirmation_id: "c".repeat(43) },
          }),
          sessionId,
          LEGACY_PROTOCOL_VERSION,
        ),
      );
      const declinedPrompt = await eventStream.stream.next("elicitation/create");
      await sendElicitationResponse(
        service,
        sessionId,
        declinedPrompt.id,
        { action: "decline" },
      );
      const declined = await responseMessage(await declinedCall);
      expect(declined.result).toMatchObject({
        structuredContent: {
          ok: false,
          error: { code: "ORDER_APPROVAL_DECLINED" },
        },
      });
      expect(commerceMocks.placeOrder).not.toHaveBeenCalled();

      const invalidCall = service.handle(
        request(
          "POST",
          "alice-test-token",
          rpcRequest(3, "tools/call", {
            name: "place_order",
            arguments: { confirmation_id: "d".repeat(43) },
          }),
          sessionId,
          LEGACY_PROTOCOL_VERSION,
        ),
      );
      const invalidPrompt = await eventStream.stream.next("elicitation/create");
      await sendElicitationResponse(
        service,
        sessionId,
        invalidPrompt.id,
        { action: "accept", content: { approve: "yes" } },
      );
      const invalid = await responseMessage(await invalidCall);
      expect(invalid.result).toMatchObject({
        structuredContent: {
          ok: false,
          error: {
            code: expect.stringMatching(/^ORDER_APPROVAL_(UNAVAILABLE|DECLINED)$/),
          },
        },
      });
      expect(commerceMocks.placeOrder).not.toHaveBeenCalled();
    } finally {
      await eventStream.cancel();
    }
  });

  it("requires a second explicit elicitation for high-value orders", async () => {
    const service = createService({ factory: createTwiggyMcpServer });
    services.push(service);
    commerceMocks.getOrderConfirmationForApproval.mockResolvedValue({
      confirmationHash: "a".repeat(64),
      cartFingerprint: "b".repeat(64),
      total: 2_500,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      requiresHighValueApproval: true,
    });
    commerceMocks.recordOrderConfirmationApprovals.mockResolvedValue(undefined);
    commerceMocks.placeOrder.mockResolvedValue({
      id: aliceId,
      orderNumber: "TG-TEST-HIGH",
      status: "PLACED",
      subtotal: 2_500,
      total: 2_500,
      estimatedDeliveryMinutes: 30,
      placedAt: new Date().toISOString(),
    });
    const sessionId = await initializeSession(service, "alice-test-token", {
      elicitation: {},
    });
    const eventStream = await openEventStream(service, sessionId);

    try {
      const call = service.handle(
        request(
          "POST",
          "alice-test-token",
          rpcRequest(2, "tools/call", {
            name: "place_order",
            arguments: { confirmation_id: "e".repeat(43) },
          }),
          sessionId,
          LEGACY_PROTOCOL_VERSION,
        ),
      );
      const ordinary = await eventStream.stream.next("elicitation/create");
      const ordinaryParams = ordinary.params as { message: string };
      await sendElicitationResponse(
        service,
        sessionId,
        ordinary.id,
        { action: "accept", content: { approve: true } },
      );

      const highValue = await eventStream.stream.next("elicitation/create");
      const highValueParams = highValue.params as { message: string };
      expect(ordinaryParams.message).toContain("₹2,500");
      expect(highValueParams.message).toContain("separate approval");
      expect(highValueParams.message).toContain("₹2,500");
      await sendElicitationResponse(
        service,
        sessionId,
        highValue.id,
        { action: "accept", content: { approve: true } },
      );

      const result = await responseMessage(await call);
      expect(result.result).toMatchObject({
        structuredContent: { ok: true },
      });
      expect(commerceMocks.recordOrderConfirmationApprovals).toHaveBeenCalledWith(
        aliceId,
        "e".repeat(43),
        expect.objectContaining({ ordinary: true, highValue: true }),
        expect.anything(),
      );
      expect(commerceMocks.placeOrder).toHaveBeenCalledTimes(1);
    } finally {
      await eventStream.cancel();
    }
  });
});
