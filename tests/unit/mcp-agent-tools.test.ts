import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  createGeminiMcpTools,
  type GeminiMcpToolOptions,
} from "../../lib/agent/mcp-tools";
import { MCP_TOOL_NAMES } from "../../lib/server/mcp-tools";

const callOptions = {
  toolCallId: "tool-call-test",
  messages: [],
  context: {},
};

function createOptions(
  callTool: GeminiMcpToolOptions["callTool"] = vi.fn<
    GeminiMcpToolOptions["callTool"]
  >().mockResolvedValue({
    structuredContent: {
      ok: false,
      error: {
        code: "FIXTURE",
        message: "Not executed.",
        suggested_next_step: "Continue the test.",
      },
    },
  }),
  overrides: Partial<GeminiMcpToolOptions> = {},
): GeminiMcpToolOptions {
  return {
    callTool,
    createApprovalHandle: vi.fn(() => "sealed-approval-handle"),
    onOrderPreview: vi.fn(),
    maxExecutions: 8,
    ...overrides,
  };
}

describe("Gemini MCP tool adapters", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("exposes and dispatches all eight MCP tools with their existing schemas", async () => {
    const callTool = vi.fn().mockResolvedValue({
      structuredContent: {
        ok: false,
        error: {
          code: "FIXTURE",
          message: "Not executed.",
          suggested_next_step: "Continue the test.",
        },
      },
    });
    const tools = createGeminiMcpTools(createOptions(callTool));
    expect(Object.keys(tools).sort()).toEqual([...MCP_TOOL_NAMES].sort());

    const results = await Promise.all([
      tools.search_restaurants.execute(
        { page: 1, limit: 20 },
        callOptions,
      ),
      tools.get_menu.execute(
        { restaurant_id: "R002", page: 1, limit: 50 },
        callOptions,
      ),
      tools.add_to_cart.execute(
        { restaurant_id: "R002", dish_id: "D0001", quantity: 1 },
        callOptions,
      ),
      tools.view_cart.execute({}, callOptions),
      tools.preview_order.execute({}, callOptions),
      tools.place_order.execute(
        { confirmation_id: "a".repeat(43) },
        callOptions,
      ),
      tools.track_order.execute(
        { order_id: "d57064e3-8aee-4123-9b49-e349a5aa7a0b" },
        callOptions,
      ),
      tools.cancel_order.execute(
        { order_id: "d57064e3-8aee-4123-9b49-e349a5aa7a0b" },
        callOptions,
      ),
    ]);

    expect(callTool.mock.calls.map(([name]) => name)).toEqual([
      "search_restaurants",
      "get_menu",
      "add_to_cart",
      "view_cart",
      "preview_order",
      "track_order",
      "cancel_order",
    ]);
    expect(results.slice(0, 5)).toEqual(
      Array.from({ length: 5 }, () => ({
        ok: false,
        error: {
          code: "FIXTURE",
          message: "Not executed.",
          suggested_next_step: "Continue the test.",
        },
      })),
    );
    expect(results[5]).toMatchObject({
      ok: false,
      error: { code: "EXPLICIT_APPROVAL_REQUIRED" },
    });
    expect(callTool).not.toHaveBeenCalledWith(
      "place_order",
      expect.anything(),
    );
  });

  it("rejects inputs that do not match the existing strict MCP schema", async () => {
    const callTool = vi.fn();
    const tools = createGeminiMcpTools(createOptions(callTool));

    const result = await Reflect.apply(
      tools.search_restaurants.execute,
      tools.search_restaurants,
      [{ unexpected: true }, callOptions],
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: "INVALID_TOOL_INPUT" },
    });
    expect(callTool).not.toHaveBeenCalled();
  });

  it("withholds the raw confirmation ID and returns only a sealed approval handle", async () => {
    const confirmationId = "c".repeat(43);
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    const onOrderPreview = vi.fn();
    const createApprovalHandle = vi.fn(() => "sealed-approval-handle");
    const callTool = vi.fn().mockResolvedValue({
      structuredContent: {
        ok: true,
        data: {
          restaurant: { restaurant_id: "R002", name: "Test restaurant" },
          items: [
            {
              dish_id: "D0001",
              name: "Test dish",
              quantity: 1,
              unit_price: 500,
              line_total: 500,
            },
          ],
          subtotal: 500,
          charges: [],
          total: 500,
          estimated_delivery: {
            available: false,
            approximate: true,
            minutes: null,
            distance_km: null,
            reason: "LOCATION_UNAVAILABLE",
          },
          confirmation_id: confirmationId,
          expires_at: expiresAt,
        },
      },
    });
    const tools = createGeminiMcpTools(
      createOptions(callTool, { onOrderPreview, createApprovalHandle }),
    );

    const result = await tools.preview_order.execute({}, callOptions);

    expect(createApprovalHandle).toHaveBeenCalledWith(
      confirmationId,
      expiresAt,
    );
    expect(onOrderPreview).toHaveBeenCalledWith({
      handle: "sealed-approval-handle",
      preview: expect.objectContaining({ total: 500 }),
      requiresHighValueApproval: false,
    });
    expect(JSON.stringify(result)).not.toContain(confirmationId);
    expect(JSON.stringify(result)).not.toContain("sealed-approval-handle");
    expect(result).toMatchObject({
      ok: true,
      data: { approval_required: true, total: 500 },
    });
  });

  it("enforces the per-request tool execution limit", async () => {
    const callTool = vi.fn().mockResolvedValue({
      structuredContent: {
        ok: false,
        error: {
          code: "FIXTURE",
          message: "Not executed.",
          suggested_next_step: "Continue the test.",
        },
      },
    });
    const tools = createGeminiMcpTools(
      createOptions(callTool, { maxExecutions: 1 }),
    );

    await tools.view_cart.execute({}, callOptions);
    const limited = await tools.search_restaurants.execute(
      { page: 1, limit: 20 },
      callOptions,
    );

    expect(callTool).toHaveBeenCalledOnce();
    expect(limited).toMatchObject({
      ok: false,
      error: { code: "TOOL_LIMIT_REACHED" },
    });
  });

  it("returns a safe failure when an MCP tool call throws", async () => {
    const secret = "never-log-this-token";
    const callTool = vi.fn().mockRejectedValue(new Error(secret));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const tools = createGeminiMcpTools(createOptions(callTool));

    const result = await tools.view_cart.execute({}, callOptions);

    expect(result).toMatchObject({
      ok: false,
      error: { code: "MCP_TOOL_UNAVAILABLE" },
    });
    expect(consoleError.mock.calls.flat().join(" ")).not.toContain(secret);
  });
});
