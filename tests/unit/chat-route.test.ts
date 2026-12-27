import { MockLanguageModelV4 } from "ai/test";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "../../app/api/chat/route";
import { getGeminiProvider } from "../../lib/agent/gemini";

const mocks = vi.hoisted(() => ({
  sessionUser: null as { id: string; email: string } | null,
  consumeRateLimit: vi.fn(),
}));

vi.mock("../../db/client", () => ({
  getDb: vi.fn(() => ({})),
}));

vi.mock("../../lib/server/sessions", () => ({
  getSessionUser: vi.fn(async (request: Request) => {
    if (!mocks.sessionUser) return null;
    return request.headers
      .get("cookie")
      ?.includes("twiggy_session=test-session")
      ? mocks.sessionUser
      : null;
  }),
}));

vi.mock("../../lib/server/rate-limit", () => ({
  consumeRateLimit: mocks.consumeRateLimit,
}));

vi.mock("../../lib/agent/gemini", () => ({
  getGeminiProvider: vi.fn(),
}));

const apiKeyMarker = "test-api-key-must-never-be-returned";

vi.mock("server-only", () => ({}));

function mockModel(
  parts: LanguageModelV4StreamPart[] = [
    { type: "stream-start", warnings: [] },
    { type: "text-start", id: "text-1" },
    { type: "text-delta", id: "text-1", delta: "Twiggy Genie is ready." },
    { type: "text-end", id: "text-1" },
    {
      type: "finish",
      finishReason: { unified: "stop", raw: "stop" },
      usage: {
        inputTokens: { total: 2, noCache: 2, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 5, text: 5, reasoning: 0 },
      },
    },
  ],
): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    modelId: "mock-gemini-model",
    doStream: {
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        start(controller) {
          for (const part of parts) controller.enqueue(part);
          controller.close();
        },
      }),
    },
  });
}

function chatRequest(
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request("http://localhost:3000/api/chat", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3000",
      cookie: "twiggy_session=test-session",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function messages(text = "Hello") {
  return {
    messages: [
      {
        id: "message-1",
        role: "user",
        parts: [{ type: "text", text }],
      },
    ],
  };
}

describe("POST /api/chat", () => {
  beforeEach(() => {
    vi.stubEnv("APP_URL", "http://localhost:3000");
    mocks.sessionUser = { id: "user-123", email: "user@example.test" };
    mocks.consumeRateLimit.mockReset();
    mocks.consumeRateLimit.mockResolvedValue({
      allowed: true,
      retryAfterSeconds: 60,
    });
    vi.mocked(getGeminiProvider).mockReset();
    vi.mocked(getGeminiProvider).mockReturnValue({
      model: mockModel(),
      modelId: "mock-gemini-model",
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("rejects requests without the authenticated session cookie", async () => {
    const response = await POST(
      chatRequest(messages(), { cookie: "", origin: "http://localhost:3000" }),
    );

    expect(response.status).toBe(401);
    expect(mocks.consumeRateLimit).not.toHaveBeenCalled();
  });

  it("rejects malformed and unsupported request shapes", async () => {
    const response = await POST(
      chatRequest({ ...messages(), userId: "attacker-selected-user" }),
    );

    expect(response.status).toBe(400);
    expect(mocks.consumeRateLimit).toHaveBeenCalledOnce();
  });

  it("rejects empty messages", async () => {
    const response = await POST(chatRequest(messages(" \n\t ")));

    expect(response.status).toBe(400);
  });

  it("rejects messages exceeding the individual length limit", async () => {
    const response = await POST(chatRequest(messages("a".repeat(4_001))));

    expect(response.status).toBe(400);
  });

  it("rejects request bodies exceeding the byte limit", async () => {
    const response = await POST(
      chatRequest({ messages: [], extra: "x".repeat(65 * 1024) }),
    );

    expect(response.status).toBe(413);
  });

  it("enforces same-origin checks before authenticating", async () => {
    const response = await POST(
      chatRequest(messages(), { origin: "https://attacker.example" }),
    );

    expect(response.status).toBe(403);
    expect(mocks.consumeRateLimit).not.toHaveBeenCalled();
  });

  it("rate-limits requests by the authenticated user", async () => {
    mocks.consumeRateLimit.mockResolvedValue({
      allowed: false,
      retryAfterSeconds: 17,
    });

    const response = await POST(chatRequest(messages()));

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("17");
    expect(mocks.consumeRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      "user-123",
      { action: "chat", limit: 20, windowMs: 60_000 },
    );
    expect(getGeminiProvider).not.toHaveBeenCalled();
  });

  it("streams a successful mocked Gemini response in the AI SDK UI format", async () => {
    const response = await POST(chatRequest(messages()));
    const streamText = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("x-vercel-ai-ui-message-stream")).toBe("v1");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(streamText).toContain("Twiggy Genie is ready.");
  });

  it("accepts completed assistant turns as multi-turn context", async () => {
    const response = await POST(
      chatRequest({
        messages: [
          {
            id: "message-1",
            role: "user",
            parts: [{ type: "text", text: "Suggest a vegetarian meal." }],
          },
          {
            id: "message-2",
            role: "assistant",
            parts: [
              {
                type: "text",
                text: "I can help with general meal ideas.",
                state: "done",
              },
            ],
          },
          {
            id: "message-3",
            role: "user",
            parts: [{ type: "text", text: "What about a light dinner?" }],
          },
        ],
      }),
    );

    expect(response.status).toBe(200);
    await response.text();
  });

  it("returns safe errors when provider initialization fails", async () => {
    vi.mocked(getGeminiProvider).mockImplementation(() => {
      throw new Error(`Provider rejected ${apiKeyMarker}`);
    });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await POST(chatRequest(messages()));
    const responseBody = await response.text();
    const loggedOutput = consoleError.mock.calls.flat().join(" ");

    expect(response.status).toBe(503);
    expect(responseBody).not.toContain(apiKeyMarker);
    expect(loggedOutput).not.toContain(apiKeyMarker);
  });

  it("redacts provider errors emitted during streaming", async () => {
    vi.mocked(getGeminiProvider).mockReturnValue({
      model: mockModel([
        { type: "stream-start", warnings: [] },
        { type: "error", error: new Error(apiKeyMarker) },
      ]),
      modelId: "mock-gemini-model",
    });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await POST(chatRequest(messages()));
    const responseBody = await response.text();
    const loggedOutput = consoleError.mock.calls.flat().join(" ");

    expect(response.status).toBe(200);
    expect(responseBody).toContain("temporarily unavailable");
    expect(responseBody).not.toContain(apiKeyMarker);
    expect(loggedOutput).not.toContain(apiKeyMarker);
  });
});
