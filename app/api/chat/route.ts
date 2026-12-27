import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  validateUIMessages,
  type UIMessage,
} from "ai";
import { z } from "zod";
import {
  createGeminiMcpTools,
  type ChatOrderApprovalMetadata,
} from "../../../lib/agent/mcp-tools";
import { getGeminiProvider } from "../../../lib/agent/gemini";
import { createChatOrderApprovalHandle } from "../../../lib/server/chat-order-approval";
import { safeErrorSummary } from "../../../lib/server/errors";
import { authenticateCommerceRequest } from "../../../lib/server/commerce-auth";
import { ApiError, errorResponse, jsonError } from "../../../lib/server/http";
import { createAuthenticatedMcpClient } from "../../../lib/server/mcp-client";
import { MCP_TOOL_BROWSER_PREVIEW_SCHEMA } from "../../../lib/server/mcp-tools";
import { consumeRateLimit } from "../../../lib/server/rate-limit";

const MAX_REQUEST_BYTES = 64 * 1024;
const MAX_MESSAGES = 24;
const MAX_MESSAGE_LENGTH = 4_000;
const CHAT_RATE_LIMIT = 20;
const CHAT_RATE_WINDOW_MS = 60 * 1_000;
const CHAT_TIMEOUT_MS = 30 * 1_000;
const MAX_OUTPUT_TOKENS = 512;
const MAX_AGENT_STEPS = 4;
const MAX_TOOL_EXECUTIONS = 8;

const approvalMetadataSchema = z
  .object({
    handle: z.string().min(1).max(2_048),
    preview: MCP_TOOL_BROWSER_PREVIEW_SCHEMA,
    requiresHighValueApproval: z.boolean().optional(),
  })
  .strict();
const messageMetadataSchema = z
  .object({
    orderApproval: approvalMetadataSchema.optional(),
  })
  .strict()
  .default({});

type ChatMessageMetadata = {
  orderApproval?: ChatOrderApprovalMetadata;
};

type ChatMessage = UIMessage<ChatMessageMetadata, never, never> & {
  role: "user" | "assistant";
  parts: Array<{
    type: "text";
    text: string;
    state?: "streaming" | "done";
  }>;
};

const messageSchema = z
  .object({
    id: z.string().min(1).max(128),
    role: z.enum(["user", "assistant"]),
    parts: z
      .array(
        z
          .object({
            type: z.literal("text"),
            text: z.string().max(MAX_MESSAGE_LENGTH),
            state: z.enum(["streaming", "done"]).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(1),
    metadata: messageMetadataSchema.optional(),
  })
  .strict()
  .superRefine((message, context) => {
    if (message.parts[0]?.text.trim().length === 0) {
      context.addIssue({
        code: "custom",
        path: ["parts", 0, "text"],
        message: "Message text must not be empty.",
      });
    }
    if (message.role !== "assistant" && message.metadata?.orderApproval) {
      context.addIssue({
        code: "custom",
        path: ["metadata", "orderApproval"],
        message: "Order approval metadata must belong to an assistant message.",
      });
    }
  });

const chatRequestSchema = z
  .object({
    messages: z.array(messageSchema).min(1).max(MAX_MESSAGES),
  })
  .strict()
  .superRefine(({ messages }, context) => {
    messages.forEach((message, index) => {
      const expectedRole = index % 2 === 0 ? "user" : "assistant";
      if (message.role !== expectedRole) {
        context.addIssue({
          code: "custom",
          path: ["messages", index, "role"],
          message: "Conversation messages must alternate user and assistant.",
        });
      }
    });

    if (messages.at(-1)?.role !== "user") {
      context.addIssue({
        code: "custom",
        path: ["messages"],
        message: "The latest message must be from the user.",
      });
    }
  });

async function readJsonBody(request: Request): Promise<unknown> {
  const contentType = request.headers.get("content-type")?.split(";")[0].trim();
  if (contentType !== "application/json") {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send a JSON request body.");
  }

  const contentLength = request.headers.get("content-length");
  if (
    contentLength &&
    /^\d+$/.test(contentLength) &&
    Number(contentLength) > MAX_REQUEST_BYTES
  ) {
    throw new ApiError(413, "REQUEST_TOO_LARGE", "The request body is too large.");
  }

  if (!request.body) {
    throw new ApiError(400, "INVALID_JSON", "The request body must be valid JSON.");
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      byteLength += value.byteLength;
      if (byteLength > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw new ApiError(413, "REQUEST_TOO_LARGE", "The request body is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new ApiError(400, "INVALID_JSON", "The request body must be valid JSON.");
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiError(400, "INVALID_JSON", "The request body must be valid JSON.");
  }
}

export async function POST(request: Request): Promise<Response> {
  let bridgePromise:
    | ReturnType<typeof createAuthenticatedMcpClient>
    | undefined;
  let cleanupPromise: Promise<void> | undefined;
  const cleanupBridge = (): Promise<void> => {
    if (!cleanupPromise) {
      cleanupPromise = (async () => {
        request.signal.removeEventListener("abort", abortHandler);
        if (!bridgePromise) return;
        try {
          const bridge = await bridgePromise;
          await bridge.close();
        } catch (error) {
          console.error(`MCP chat cleanup failed (${safeErrorSummary(error)}).`);
        }
      })();
    }
    return cleanupPromise;
  };
  const abortHandler = () => {
    void cleanupBridge();
  };
  request.signal.addEventListener("abort", abortHandler, { once: true });

  try {
    const auth = await authenticateCommerceRequest(request, true);
    if ("response" in auth) return auth.response;

    const rate = await consumeRateLimit(auth.database, auth.user.id, {
      action: "chat",
      limit: CHAT_RATE_LIMIT,
      windowMs: CHAT_RATE_WINDOW_MS,
    });
    if (!rate.allowed) {
      return jsonError(
        429,
        "RATE_LIMITED",
        "Too many chat requests. Please try again shortly.",
        { "Retry-After": String(rate.retryAfterSeconds) },
      );
    }

    const body = await readJsonBody(request);
    const parsed = chatRequestSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(400, "INVALID_REQUEST", "One or more chat fields are invalid.");
    }

    const messages = await validateUIMessages<ChatMessage>({
      messages: parsed.data.messages,
      metadataSchema: messageMetadataSchema,
    });
    const modelMessages = await convertToModelMessages<ChatMessage>(
      messages.map((message) => ({
        role: message.role,
        parts: message.parts,
      })),
    );

    let responseStream: ReadableStream<import("ai").UIMessageChunk>;
    try {
      const { model } = getGeminiProvider();
      let orderApproval: ChatOrderApprovalMetadata | undefined;
      const tools = createGeminiMcpTools({
        callTool: async (name, arguments_) => {
          bridgePromise ??= createAuthenticatedMcpClient(
            auth.user.id,
            auth.database,
            request.signal,
          );
          const bridge = await bridgePromise;
          return bridge.client.callTool({ name, arguments: arguments_ });
        },
        createApprovalHandle: (confirmationId, expiresAt) =>
          createChatOrderApprovalHandle(
            auth.user.id,
            confirmationId,
            expiresAt,
          ),
        onOrderPreview: (approval) => {
          orderApproval = approval;
        },
        maxExecutions: MAX_TOOL_EXECUTIONS,
      });
      const result = streamText({
        model,
        system:
          "You are Twiggy Genie, a helpful food-ordering assistant. Use the available tools for live restaurant, menu, cart, and order information. Never claim a tool succeeded unless it returned success. Always preview an order before discussing its total. Show the complete preview and wait for the user to approve it through the explicit order approval action. Never attempt to place an order yourself; only that separate server-verified action can place it. For restaurant search, do not set open=true unless the user explicitly asks for restaurants that are currently open or available now. Preserve the user's city, diet, allergen and budget constraints; do not silently weaken them. If the first search returns zero, explain that honestly and ask whether to broaden only optional filters. Do not retry identical search arguments.",
        messages: modelMessages,
        tools,
        stopWhen: isStepCount(MAX_AGENT_STEPS),
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        temperature: 0.6,
        maxRetries: 0,
        timeout: {
          totalMs: CHAT_TIMEOUT_MS,
          firstChunkMs: CHAT_TIMEOUT_MS,
          chunkMs: CHAT_TIMEOUT_MS,
        },
        abortSignal: request.signal,
        onFinish: cleanupBridge,
        onAbort: cleanupBridge,
        onError: ({ error }) => {
          console.error(`Chat generation failed (${safeErrorSummary(error)}).`);
          void cleanupBridge();
        },
      });

      responseStream = toUIMessageStream({
        stream: result.stream,
        sendReasoning: false,
        messageMetadata: ({ part }) =>
          part.type === "finish" && orderApproval
            ? { orderApproval }
            : undefined,
        onError: () => "The assistant is temporarily unavailable. Please try again.",
        onEnd: cleanupBridge,
      });
    } catch (error) {
      await cleanupBridge();
      console.error(`Chat generation could not start (${safeErrorSummary(error)}).`);
      return jsonError(
        503,
        "CHAT_UNAVAILABLE",
        "Chat is temporarily unavailable. Please try again later.",
      );
    }

    return createUIMessageStreamResponse({
      stream: responseStream,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    await cleanupBridge();
    return errorResponse(error);
  }
}
