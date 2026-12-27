import {
  DefaultChatTransport,
  readUIMessageStream,
  type UIMessage,
  type UITools,
} from "ai";

export const CHAT_MAX_MESSAGE_LENGTH = 4_000;
export const CHAT_MAX_MESSAGES = 24;

export interface ChatMetadata {
  orderApproval?: {
    handle: string;
    preview: Record<string, unknown>;
    requiresHighValueApproval?: boolean;
  };
}

export type ChatMessage = UIMessage<ChatMetadata, never, UITools>;

export class ChatRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ChatRequestError";
  }
}

export function validateChatText(text: string): string | null {
  if (!text.trim()) return "Enter a message before sending.";
  if (text.length > CHAT_MAX_MESSAGE_LENGTH) {
    return `Messages must be ${CHAT_MAX_MESSAGE_LENGTH.toLocaleString()} characters or fewer.`;
  }
  return null;
}

export function createChatMessageId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `message-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function getChatText(message: ChatMessage): string {
  return message.parts
    .filter((part): part is Extract<typeof part, { type: "text" }> =>
      part.type === "text",
    )
    .map((part) => part.text)
    .join("");
}

export function createUserChatMessage(text: string): ChatMessage {
  return {
    id: createChatMessageId(),
    role: "user",
    parts: [{ type: "text", text }],
  } as ChatMessage;
}

export function createAssistantChatMessage(
  text = "",
): ChatMessage {
  return {
    id: createChatMessageId(),
    role: "assistant",
    parts: [{ type: "text", text, state: "streaming" }],
  } as ChatMessage;
}

export function buildChatRequestMessages(
  messages: ChatMessage[],
): ChatMessage[] {
  const serialized: ChatMessage[] = [];

  for (const message of messages.slice(-CHAT_MAX_MESSAGES)) {
    const textParts = message.parts
      .filter((part) => part.type === "text")
      .map((part) => ({
        type: "text" as const,
        text: getChatText({ ...message, parts: [part] } as ChatMessage),
        ...(part.type === "text" && part.state
          ? { state: part.state }
          : {}),
      }))
      .filter((part) => part.text.trim().length > 0);

    if (textParts.length === 0) {
      continue;
    }

    const serializedMessage = {
      id: message.id,
      role: message.role,
      parts: textParts,
      ...(message.role === "assistant" && message.metadata
        ? { metadata: message.metadata }
        : {}),
    } as ChatMessage;

    const previous = serialized.at(-1);
    if (previous?.role === serializedMessage.role) {
      if (serializedMessage.role === "user") {
        serialized[serialized.length - 1] = serializedMessage;
      } else {
        serialized[serialized.length - 1] = serializedMessage;
      }
      continue;
    }

    serialized.push(serializedMessage);
  }

  while (
    serialized.length > 0 &&
    serialized[0]?.role !== "user"
  ) {
    serialized.shift();
  }

  while (
    serialized.length > 0 &&
    serialized.at(-1)?.role !== "user"
  ) {
    serialized.pop();
  }

  const alternating = serialized.every(
    (message, index) =>
      message.role === (index % 2 === 0 ? "user" : "assistant"),
  );

  if (serialized.length === 0 || !alternating) {
    const latestUser = [...messages]
      .reverse()
      .find(
        (message) =>
          message.role === "user" &&
          getChatText(message).trim().length > 0,
      );
    if (!latestUser) return [];
    return [
      {
        id: latestUser.id,
        role: "user",
        parts: [
          {
            type: "text",
            text: getChatText(latestUser),
          },
        ],
      } as ChatMessage,
    ];
  }

  return serialized;
}

export function buildChatRequestBody(
  messages: ChatMessage[],
): { messages: ChatMessage[] } {
  return { messages: buildChatRequestMessages(messages) };
}

export function createChatTransport() {
  return new DefaultChatTransport<ChatMessage>({
    api: "/api/chat",
    credentials: "same-origin",
    prepareSendMessagesRequest: ({ messages }) => ({
      body: buildChatRequestBody(messages),
      credentials: "same-origin",
    }),
    fetch: async (input, init) => {
      const response = await fetch(input, {
        ...init,
        credentials: "same-origin",
      });
      if (response.ok) return response;

      let message = "Chat is temporarily unavailable.";
      try {
        const payload = (await response.json()) as {
          error?: { message?: string };
        };
        if (payload.error?.message) message = payload.error.message;
      } catch {
        // Keep a safe generic message.
      }
      throw new ChatRequestError(response.status, message);
    },
  });
}

export async function streamChatResponse({
  transport,
  messages,
  chatId,
  abortSignal,
  onUpdate,
}: {
  transport: DefaultChatTransport<ChatMessage>;
  messages: ChatMessage[];
  chatId: string;
  abortSignal: AbortSignal;
  onUpdate: (message: ChatMessage) => void;
}): Promise<void> {
  const stream = await transport.sendMessages({
    trigger: "submit-message",
    chatId,
    messageId: undefined,
    messages: buildChatRequestMessages(messages),
    abortSignal,
  });

  for await (const message of readUIMessageStream<ChatMessage>({
    stream,
    terminateOnError: false,
  })) {
    onUpdate(message);
  }
}

export function isSensitiveChatText(text: string): boolean {
  return (
    /(?:api[_ -]?key|database[_ -]?url|bearer|confirmation[_ -]?id|token)/i.test(
      text,
    ) &&
    /(?:secret|credential|value|prefix|handle)/i.test(text)
  );
}

export type ToolExecutionStatus = "running" | "completed" | "failed";

export interface RestaurantToolResult {
  id?: string;
  name: string;
  cuisine?: string;
  city?: string;
  rating?: number;
  priceBand?: number;
  openNow?: boolean | null;
  estimatedMinutes?: number | null;
}

export interface MenuToolResult {
  id?: string;
  name: string;
  price?: number;
  vegType?: string;
  jainFriendly?: boolean;
  spiceLevel?: number;
  prepMinutes?: number;
}

export interface ToolExecution {
  key: string;
  toolCallId?: string;
  name: string;
  status: ToolExecutionStatus;
  succeeded: boolean;
  summary: string;
  addedDishName?: string;
  restaurants: RestaurantToolResult[];
  dishes: MenuToolResult[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toolNameFromPart(part: Record<string, unknown>): string | null {
  if (typeof part.toolName === "string") return part.toolName;
  if (
    typeof part.type === "string" &&
    part.type.startsWith("tool-")
  ) {
    return part.type.slice("tool-".length);
  }
  return null;
}

function redactSensitiveText(value: string): string {
  return value
    .replace(/(?:bearer\s+[^\s]+)/gi, "[redacted]")
    .replace(/(?:confirmation[_-]?id|approval[_-]?handle)[=:]?\s*[A-Za-z0-9_-]+/gi, "[redacted]");
}

function toolDescription(name: string): string {
  const descriptions: Record<string, string> = {
    search_restaurants: "Searching restaurants",
    get_menu: "Checking restaurant menu",
    add_to_cart: "Adding dishes to cart",
    view_cart: "Reviewing your cart",
    preview_order: "Preparing your order preview",
    place_order: "Placing order",
    track_order: "Checking order status",
    cancel_order: "Cancelling order",
  };
  return descriptions[name] ?? `Running ${name}`;
}

function summarizeOutput(name: string, output: unknown): string {
  if (!isRecord(output)) return "Tool completed.";
  if (output.ok === false) {
    const error = isRecord(output.error) ? output.error : null;
    const message =
      error && typeof error.message === "string"
        ? redactSensitiveText(error.message)
        : null;
    return message ?? "Tool request failed.";
  }
  if (name === "search_restaurants") {
    const data = isRecord(output.data) ? output.data : null;
    const restaurants = Array.isArray(data?.restaurants)
      ? data.restaurants
      : [];
    return restaurants.length === 1
      ? "1 restaurant found."
      : `${restaurants.length} restaurants found.`;
  }
  if (name === "get_menu") {
    const data = isRecord(output.data) ? output.data : null;
    const dishes = Array.isArray(data?.dishes) ? data.dishes : [];
    return dishes.length === 1
      ? "1 menu item loaded."
      : `${dishes.length} menu items loaded.`;
  }
  if (name === "add_to_cart") return "Cart updated.";
  if (name === "view_cart") return "Cart reviewed.";
  if (name === "preview_order") return "Order preview prepared.";
  if (name === "place_order") return "Order placement response received.";
  if (name === "track_order") return "Order status retrieved.";
  if (name === "cancel_order") return "Cancellation response received.";
  return "Tool completed.";
}

function mapRestaurantResults(output: unknown): RestaurantToolResult[] {
  if (!isRecord(output) || output.ok !== true) return [];
  const data = isRecord(output.data) ? output.data : null;
  if (!data || !Array.isArray(data.restaurants)) return [];
  return data.restaurants
    .filter(isRecord)
    .map((restaurant) => {
      const estimated = isRecord(restaurant.estimatedDelivery)
        ? restaurant.estimatedDelivery
        : null;
      const restaurantId =
        typeof restaurant.id === "string"
          ? restaurant.id
          : typeof restaurant.restaurant_id === "string"
            ? restaurant.restaurant_id
            : undefined;
      const openNowValue =
        restaurant.openNow !== undefined
          ? restaurant.openNow
          : restaurant.open_now;
      return {
        ...(restaurantId
          ? { id: restaurantId }
          : {}),
        name:
          typeof restaurant.name === "string"
            ? restaurant.name
            : "Restaurant",
        ...(typeof restaurant.cuisine === "string"
          ? { cuisine: restaurant.cuisine }
          : {}),
        ...(typeof restaurant.city === "string"
          ? { city: restaurant.city }
          : {}),
        ...(typeof restaurant.rating === "number"
          ? { rating: restaurant.rating }
          : {}),
        ...(typeof restaurant.priceBand === "number"
          ? { priceBand: restaurant.priceBand }
          : {}),
        openNow:
          typeof openNowValue === "boolean" ? openNowValue : null,
        ...(estimated && typeof estimated.minutes === "number"
          ? { estimatedMinutes: estimated.minutes }
          : {}),
      };
    });
}

function mapMenuResults(output: unknown): MenuToolResult[] {
  if (!isRecord(output) || output.ok !== true) return [];
  const data = isRecord(output.data) ? output.data : null;
  if (!data || !Array.isArray(data.dishes)) return [];
  return data.dishes
    .filter(isRecord)
    .map((dish) => ({
      ...(typeof dish.id === "string" ? { id: dish.id } : {}),
      name: typeof dish.name === "string" ? dish.name : "Menu item",
      ...(typeof dish.price === "number" ? { price: dish.price } : {}),
      ...(typeof dish.vegType === "string"
        ? { vegType: dish.vegType }
        : {}),
      ...(typeof dish.jainFriendly === "boolean"
        ? { jainFriendly: dish.jainFriendly }
        : {}),
      ...(typeof dish.spiceLevel === "number"
        ? { spiceLevel: dish.spiceLevel }
        : {}),
      ...(typeof dish.prepMinutes === "number"
        ? { prepMinutes: dish.prepMinutes }
        : {}),
    }));
}

function addedDishNameFromOutput(
  name: string,
  input: unknown,
  output: unknown,
): string | undefined {
  if (name !== "add_to_cart" || !isRecord(input) || !isRecord(output)) {
    return undefined;
  }
  if (output.ok !== true || typeof input.dish_id !== "string") {
    return undefined;
  }
  const data = isRecord(output.data) ? output.data : null;
  const cart = isRecord(data?.cart) ? data.cart : null;
  if (!cart || !Array.isArray(cart.items)) return undefined;
  const addedItem = cart.items.find(
    (item) => isRecord(item) && item.dish_id === input.dish_id,
  );
  return isRecord(addedItem) && typeof addedItem.name === "string"
    ? addedItem.name
    : undefined;
}

export function extractToolExecutions(
  message: ChatMessage,
): ToolExecution[] {
  const executions: ToolExecution[] = [];
  message.parts.forEach((part, index) => {
    const record = part as unknown as Record<string, unknown>;
    if (!isRecord(record)) return;
    if (
      record.type !== "dynamic-tool" &&
      (typeof record.type !== "string" ||
        !record.type.startsWith("tool-"))
    ) {
      return;
    }
    const name = toolNameFromPart(record);
    if (!name) return;
    const toolCallId =
      typeof record.toolCallId === "string"
        ? record.toolCallId
        : undefined;
    const state =
      typeof record.state === "string"
        ? record.state
        : "input-streaming";
    let status: ToolExecutionStatus = "running";
    if (state === "output-available") status = "completed";
    if (state === "output-error" || state === "output-denied") {
      status = "failed";
    }
    const summary =
      status === "failed"
        ? typeof record.errorText === "string"
          ? redactSensitiveText(record.errorText)
          : "Tool request failed."
        : status === "completed"
          ? summarizeOutput(name, record.output)
          : toolDescription(name);
    const addedDishName = addedDishNameFromOutput(
      name,
      record.input,
      record.output,
    );

    const execution: ToolExecution = {
      key: toolCallId ?? `${name}-${index}`,
      ...(toolCallId ? { toolCallId } : {}),
      name,
      status,
      succeeded:
        status === "completed" &&
        isRecord(record.output) &&
        record.output.ok === true,
      summary,
      ...(addedDishName ? { addedDishName } : {}),
      restaurants: mapRestaurantResults(record.output),
      dishes: mapMenuResults(record.output),
    };
    const existingIndex = executions.findIndex(
      (item) => item.key === execution.key,
    );
    if (existingIndex < 0) {
      executions.push(execution);
    } else {
      const existing = executions[existingIndex];
      const statusPriority: Record<ToolExecutionStatus, number> = {
        running: 1,
        completed: 2,
        failed: 3,
      };
      executions[existingIndex] = {
        ...existing,
        ...execution,
        status:
          statusPriority[execution.status] >= statusPriority[existing.status]
            ? execution.status
            : existing.status,
        summary:
          execution.status === "completed" ||
          execution.status === "failed"
            ? execution.summary
            : existing.summary,
        restaurants:
          execution.restaurants.length > 0
            ? execution.restaurants
            : existing.restaurants,
        dishes:
          execution.dishes.length > 0
            ? execution.dishes
            : existing.dishes,
      };
    }
  });
  return executions;
}
