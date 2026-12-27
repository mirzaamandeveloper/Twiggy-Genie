import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  CHAT_MAX_MESSAGES,
  buildChatRequestBody,
  buildChatRequestMessages,
  createChatTransport,
  createAssistantChatMessage,
  createUserChatMessage,
  extractToolExecutions,
  getChatText,
  isSensitiveChatText,
  validateChatText,
  type ChatMessage,
} from "../../lib/client/chat";
import { RestaurantResultCard } from "../../components/chat/RestaurantResultCard";

describe("chat UI state and validation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses the prepared body so DefaultChatTransport sends only messages", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("data: {}\n\n", {
        status: 200,
        headers: {
          "content-type": "text/event-stream",
          "x-vercel-ai-ui-message-stream": "v1",
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const transport = createChatTransport();
    await transport.sendMessages({
      trigger: "submit-message",
      chatId: "test-chat",
      messageId: undefined,
      messages: [createUserChatMessage("Find vegetarian food under ₹300.")],
      abortSignal: undefined,
    });

    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(requestInit.body as string) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(["messages"]);
    expect(body).not.toHaveProperty("id");
    expect(body).not.toHaveProperty("trigger");
    expect(body).not.toHaveProperty("messageId");
  });

  it("builds only the server-accepted messages envelope for the first turn", () => {
    const user = createUserChatMessage("Find vegetarian food under ₹300.");
    const body = buildChatRequestBody([user]);

    expect(Object.keys(body)).toEqual(["messages"]);
    expect(body).not.toHaveProperty("id");
    expect(body).not.toHaveProperty("trigger");
    expect(body).not.toHaveProperty("messageId");
    expect(body.messages).toEqual([
      expect.objectContaining({
        role: "user",
        parts: [
          {
            type: "text",
            text: "Find vegetarian food under ₹300.",
          },
        ],
      }),
    ]);
  });

  it("preserves multiple text-only turns and assistant approval metadata", () => {
    const user = createUserChatMessage("Hello");
    const assistant = {
      ...createAssistantChatMessage("I can help."),
      parts: [
        { type: "text" as const, text: "I can help.", state: "done" as const },
      ],
      metadata: {
        orderApproval: {
          handle: "sealed-placeholder",
          preview: { total: 2_001 },
          requiresHighValueApproval: true,
        },
      },
    } as ChatMessage;
    const secondUser = createUserChatMessage("Please confirm.");
    const body = buildChatRequestBody([user, assistant, secondUser]);

    expect(body.messages.map(({ role }) => role)).toEqual([
      "user",
      "assistant",
      "user",
    ]);
    expect(body.messages[1]?.parts).toEqual([
      { type: "text", text: "I can help.", state: "done" },
    ]);
    expect(body.messages[1]?.metadata).toEqual({
      orderApproval: {
        handle: "sealed-placeholder",
        preview: { total: 2_001 },
        requiresHighValueApproval: true,
      },
    });
  });

  it("removes tool-only assistant turns without losing the latest user prompt", () => {
    const firstUser = createUserChatMessage("Find vegetarian food.");
    const toolOnlyAssistant = {
      ...createAssistantChatMessage(""),
      parts: [
        {
          type: "tool-search_restaurants",
          toolCallId: "call-1",
          state: "output-available",
          input: { city: "Hyderabad" },
          output: { ok: true, data: { restaurants: [] } },
        },
      ],
    } as ChatMessage;
    const latestUser = createUserChatMessage(
      "Show the vegetarian options.",
    );

    const serialized = buildChatRequestMessages([
      firstUser,
      toolOnlyAssistant,
      latestUser,
    ]);

    expect(serialized).toEqual([
      expect.objectContaining({
        role: "user",
        parts: [
          {
            type: "text",
            text: "Show the vegetarian options.",
          },
        ],
      }),
    ]);
  });

  it("preserves text and tool-only assistant turns without empty parts", () => {
    const user = createUserChatMessage("Find restaurants.");
    const textAssistant = createAssistantChatMessage(
      "I found matching restaurants.",
    );
    const toolOnlyAssistant = {
      ...createAssistantChatMessage(""),
      parts: [
        {
          type: "dynamic-tool",
          toolName: "get_menu",
          toolCallId: "call-2",
          state: "output-available",
          input: { restaurant_id: "R070" },
          output: { ok: true, data: { dishes: [] } },
        },
      ],
    } as ChatMessage;
    const latestUser = createUserChatMessage("Choose one.");

    const serialized = buildChatRequestMessages([
      user,
      textAssistant,
      toolOnlyAssistant,
      latestUser,
    ]);

    expect(serialized).toHaveLength(3);
    expect(serialized.map(({ role }) => role)).toEqual([
      "user",
      "assistant",
      "user",
    ]);
    expect(serialized.every((message) => message.parts.length >= 1)).toBe(
      true,
    );
    expect(serialized[1]?.parts[0]).toEqual(
      expect.objectContaining({
        type: "text",
        text: "I found matching restaurants.",
      }),
    );
  });

  it("handles multiple tool-only assistant turns and keeps a latest user prompt", () => {
    const toolOnlyOne = {
      ...createAssistantChatMessage(""),
      parts: [
        {
          type: "dynamic-tool",
          toolName: "search_restaurants",
          toolCallId: "call-1",
          state: "output-available",
          input: { city: "Hyderabad" },
          output: { ok: true, data: { restaurants: [] } },
        },
      ],
    } as ChatMessage;
    const toolOnlyTwo = {
      ...createAssistantChatMessage(""),
      parts: [
        {
          type: "dynamic-tool",
          toolName: "search_restaurants",
          toolCallId: "call-2",
          state: "output-available",
          input: { city: "Hyderabad", open: true },
          output: { ok: true, data: { restaurants: [] } },
        },
      ],
    } as ChatMessage;
    const latestUser = createUserChatMessage(
      "Show broader vegetarian options.",
    );

    const serialized = buildChatRequestMessages([
      toolOnlyOne,
      toolOnlyTwo,
      latestUser,
    ]);

    expect(serialized).toEqual([
      expect.objectContaining({
        role: "user",
        parts: [
          expect.objectContaining({
            type: "text",
            text: "Show broader vegetarian options.",
          }),
        ],
      }),
    ]);
  });

  it("renders welcome prompt content by validating suggested text", () => {
    expect(validateChatText("")).toBe("Enter a message before sending.");
    expect(validateChatText(" \n ")).toBe(
      "Enter a message before sending.",
    );
  });

  it("enforces the 4,000-character message limit", () => {
    expect(validateChatText("a".repeat(4_001))).toContain(
      "4,000 characters",
    );
    expect(validateChatText("Find vegetarian food under ₹300.")).toBeNull();
  });

  it("maintains user and assistant message ordering", () => {
    const user = createUserChatMessage("Hello");
    const assistant = createAssistantChatMessage("Hi");
    expect([user, assistant].map((message) => message.role)).toEqual([
      "user",
      "assistant",
    ]);
    expect(getChatText(user)).toBe("Hello");
    expect(getChatText(assistant)).toBe("Hi");
  });

  it("limits request history to the backend message count", () => {
    const messages = Array.from({ length: CHAT_MAX_MESSAGES + 5 }).map(
      (_, index) =>
        index % 2 === 0
          ? createUserChatMessage(`User ${index}`)
          : createAssistantChatMessage(`Assistant ${index}`),
    );
    const requestMessages = buildChatRequestMessages(messages);
    expect(requestMessages.length).toBeLessThanOrEqual(CHAT_MAX_MESSAGES);
    expect(requestMessages.length).toBeGreaterThan(0);
    expect(requestMessages[0]?.role).toBe("user");
    expect(requestMessages.at(-1)?.role).toBe("user");
    expect(
      requestMessages.every(
        (message, index) =>
          message.role === (index % 2 === 0 ? "user" : "assistant"),
      ),
    ).toBe(true);
  });

  it("never submits model-sensitive credential text", () => {
    expect(
      isSensitiveChatText(
        "The API key secret value is visible",
      ),
    ).toBe(true);
    expect(
      isSensitiveChatText("Find vegetarian food under ₹300."),
    ).toBe(false);
  });

  it("creates independent text-only chat messages", () => {
    const first = createUserChatMessage("One");
    const second = createUserChatMessage("Two");
    expect(first.id).not.toBe(second.id);
    expect(getChatText(first)).toBe("One");
    expect(getChatText(second)).toBe("Two");
  });

  it("renders actual tool-start and tool-success events", () => {
    const message = {
      id: "assistant-tool",
      role: "assistant",
      parts: [
        {
          type: "tool-search_restaurants",
          toolCallId: "call-1",
          state: "input-available",
          input: { city: "Bengaluru" },
        },
        {
          type: "tool-search_restaurants",
          toolCallId: "call-1",
          state: "output-available",
          input: { city: "Bengaluru" },
          output: {
            ok: true,
            data: {
              restaurants: [
                {
                  id: "R001",
                  name: "Test Kitchen",
                  cuisine: "South Indian",
                  city: "Bengaluru",
                  rating: 4.5,
                  priceBand: 2,
                  openNow: true,
                  estimatedDelivery: { minutes: 35 },
                },
              ],
            },
          },
        },
      ],
    } as unknown as ChatMessage;

    const executions = extractToolExecutions(message);
    expect(executions).toHaveLength(1);
    expect(executions[0]).toMatchObject({
      toolCallId: "call-1",
      name: "search_restaurants",
      status: "completed",
      summary: "1 restaurant found.",
    });
    expect(executions[0].restaurants[0]).toMatchObject({
      id: "R001",
      name: "Test Kitchen",
      rating: 4.5,
      openNow: true,
      estimatedMinutes: 35,
    });
  });

  it("only treats a server-confirmed add_to_cart result as a success", () => {
    const succeeded = {
      id: "assistant-add-cart",
      role: "assistant",
      parts: [
        {
          type: "tool-add_to_cart",
          toolCallId: "add-cart-1",
          state: "output-available",
          input: { dish_id: "D0001" },
          output: {
            ok: true,
            data: {
              cart: {
                items: [{ dish_id: "D0001", name: "Paneer Tikka", quantity: 1 }],
              },
            },
          },
        },
      ],
    } as unknown as ChatMessage;
    const failed = {
      ...succeeded,
      id: "assistant-add-cart-failed",
      parts: [
        {
          type: "tool-add_to_cart",
          toolCallId: "add-cart-2",
          state: "output-available",
          input: { dish_id: "D0001" },
          output: {
            ok: false,
            error: { code: "RESTAURANT_CLOSED", message: "Restaurant closed." },
          },
        },
      ],
    } as unknown as ChatMessage;

    expect(extractToolExecutions(succeeded)[0]).toMatchObject({
      succeeded: true,
      addedDishName: "Paneer Tikka",
    });
    expect(extractToolExecutions(failed)[0]).toMatchObject({
      status: "completed",
      succeeded: false,
    });
    expect(extractToolExecutions(failed)[0]?.addedDishName).toBeUndefined();
  });

  it("maps MCP restaurant_id into a card navigation ID", () => {
    const message = {
      id: "assistant-restaurant-id",
      role: "assistant",
      parts: [
        {
          type: "tool-search_restaurants",
          toolCallId: "call-r070",
          state: "output-available",
          input: { city: "Hyderabad" },
          output: {
            ok: true,
            data: {
              restaurants: [
                {
                  restaurant_id: "R070",
                  name: "Biryani Hub 70",
                  cuisine: "Healthy",
                  city: "Hyderabad",
                  rating: 4.7,
                  price_band: 2,
                  open_now: true,
                  open_hours: "18:00-02:00",
                  lowest_matching_dish_price: 180,
                  estimatedDelivery: { minutes: 35 },
                },
              ],
            },
          },
        },
      ],
    } as unknown as ChatMessage;

    const [execution] = extractToolExecutions(message);
    expect(execution.restaurants[0]).toMatchObject({
      id: "R070",
      name: "Biryani Hub 70",
      rating: 4.7,
      openNow: true,
    });
  });

  it("does not fabricate a navigation ID for missing restaurant data", () => {
    const message = {
      id: "assistant-missing-id",
      role: "assistant",
      parts: [
        {
          type: "tool-search_restaurants",
          toolCallId: "call-missing",
          state: "output-available",
          input: { city: "Hyderabad" },
          output: {
            ok: true,
            data: {
              restaurants: [
                {
                  name: "Restaurant without ID",
                  cuisine: "Healthy",
                  city: "Hyderabad",
                },
              ],
            },
          },
        },
      ],
    } as unknown as ChatMessage;

    const [execution] = extractToolExecutions(message);
    expect(execution.restaurants[0]).toMatchObject({
      name: "Restaurant without ID",
    });
    expect(execution.restaurants[0]?.id).toBeUndefined();
    expect(execution.restaurants[0]?.openNow).toBeNull();
  });

  it("renders the full restaurant card as an accessible navigation link", () => {
    const markup = renderToStaticMarkup(
      createElement(RestaurantResultCard, {
        restaurant: {
          id: "R070",
          name: "Biryani Hub 70",
          cuisine: "Healthy",
          city: "Hyderabad",
          rating: 4.7,
          openNow: false,
        },
      }),
    );

    expect(markup).toContain('href="/restaurants/R070"');
    expect(markup).toContain('aria-label="View menu for Biryani Hub 70"');
    expect(markup).toContain("Biryani Hub 70");
    expect(markup).toContain("★ 4.7");
    expect(markup).toContain("Closed");
    expect(markup).toContain("bg-rose-100 text-rose-800");
    expect(markup).toContain("focus-visible:outline");
    expect(markup.match(/<a\b/g)).toHaveLength(1);
    expect(markup).not.toContain("<article");
  });

  it("URL-encodes restaurant IDs in the detail link", () => {
    const markup = renderToStaticMarkup(
      createElement(RestaurantResultCard, {
        restaurant: {
          id: "R/070",
          name: "Biryani Hub 70",
        },
      }),
    );

    expect(markup).toContain('href="/restaurants/R%2F070"');
  });

  it("keeps cards without valid IDs non-interactive", () => {
    const markup = renderToStaticMarkup(
      createElement(RestaurantResultCard, {
        restaurant: {
          id: "",
          name: "Restaurant without an ID",
        },
      }),
    );

    expect(markup).toContain("<article");
    expect(markup).not.toContain("<a ");
    expect(markup).toContain("Restaurant without an ID");
  });

  it("maps tool errors and repeated calls with stable call IDs", () => {
    const message = {
      id: "assistant-errors",
      role: "assistant",
      parts: [
        {
          type: "dynamic-tool",
          toolName: "get_menu",
          toolCallId: "menu-1",
          state: "output-error",
          input: {},
          errorText: "Bearer test-token could not access the menu",
        },
        {
          type: "dynamic-tool",
          toolName: "get_menu",
          toolCallId: "menu-2",
          state: "output-available",
          input: {},
          output: {
            ok: true,
            data: {
              dishes: [
                {
                  id: "D0001",
                  name: "Masala Dosa",
                  price: 180,
                  vegType: "veg",
                  jainFriendly: true,
                  spiceLevel: 2,
                  prepMinutes: 15,
                },
              ],
            },
          },
        },
      ],
    } as unknown as ChatMessage;

    const executions = extractToolExecutions(message);
    expect(executions).toHaveLength(2);
    expect(executions[0]).toMatchObject({
      toolCallId: "menu-1",
      name: "get_menu",
      status: "failed",
    });
    expect(executions[0].summary).not.toContain("test-token");
    expect(executions[1].dishes[0]).toMatchObject({
      id: "D0001",
      name: "Masala Dosa",
      price: 180,
      jainFriendly: true,
    });
  });

  it("handles missing tool-call IDs and aborted or incomplete streams", () => {
    const message = {
      id: "assistant-incomplete",
      role: "assistant",
      parts: [
        {
          type: "tool-view_cart",
          state: "input-streaming",
          input: {},
        },
        {
          type: "dynamic-tool",
          toolName: "track_order",
          state: "input-available",
          input: {},
        },
      ],
    } as unknown as ChatMessage;

    const executions = extractToolExecutions(message);
    expect(executions).toHaveLength(2);
    expect(executions[0].status).toBe("running");
    expect(executions[0].key).toContain("view_cart");
    expect(executions[1].status).toBe("running");
  });

  it("does not fabricate tool events from normal text", () => {
    const message = {
      id: "assistant-text",
      role: "assistant",
      parts: [{ type: "text", text: "Try a vegetarian dinner." }],
    } as unknown as ChatMessage;
    expect(extractToolExecutions(message)).toEqual([]);
  });

  it("redacts confirmation IDs and approval handles from tool summaries", () => {
    const message = {
      id: "assistant-redaction",
      role: "assistant",
      parts: [
        {
          type: "dynamic-tool",
          toolName: "preview_order",
          toolCallId: "preview-1",
          state: "output-error",
          input: {},
          errorText:
            "confirmation_id abc123 approval_handle secret456 bearer test-token",
        },
      ],
    } as unknown as ChatMessage;
    const [execution] = extractToolExecutions(message);
    expect(execution.summary).not.toContain("abc123");
    expect(execution.summary).not.toContain("secret456");
    expect(execution.summary).not.toContain("test-token");
  });
});
