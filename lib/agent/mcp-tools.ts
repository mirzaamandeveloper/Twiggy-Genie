import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { safeErrorSummary } from "../server/errors";
import {
  MCP_TOOL_BROWSER_PREVIEW_SCHEMA,
  MCP_TOOL_DESCRIPTIONS,
  MCP_TOOL_INPUT_SCHEMAS,
  MCP_TOOL_NAMES,
  MCP_TOOL_OUTPUT_SCHEMAS,
} from "../server/mcp-tools";
import { HIGH_VALUE_ORDER_THRESHOLD } from "../../services/commerce/orders";

type McpToolName = (typeof MCP_TOOL_NAMES)[number];
export type BrowserOrderPreview = z.output<
  typeof MCP_TOOL_BROWSER_PREVIEW_SCHEMA
>;

export interface ChatOrderApprovalMetadata {
  handle: string;
  preview: BrowserOrderPreview;
  requiresHighValueApproval: boolean;
}

export interface GeminiMcpToolOptions {
  callTool: (
    name: McpToolName,
    arguments_: Record<string, unknown>,
  ) => Promise<{ isError?: boolean; structuredContent?: unknown }>;
  createApprovalHandle: (
    confirmationId: string,
    expiresAt: string,
  ) => string;
  onOrderPreview: (approval: ChatOrderApprovalMetadata) => void;
  maxExecutions: number;
}

function toolFailure(code: string, message: string) {
  return {
    ok: false as const,
    error: {
      code,
      message,
      suggested_next_step: "Review the request and try again.",
    },
  };
}

const adapterResultSchema = z.discriminatedUnion("ok", [
  z
    .object({
      ok: z.literal(true),
      data: z.record(z.string(), z.unknown()),
    })
    .strict(),
  z
    .object({
      ok: z.literal(false),
      error: z
        .object({
          code: z.string(),
          message: z.string(),
          suggested_next_step: z.string(),
        })
        .strict(),
    })
    .strict(),
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toolDescription(
  name: McpToolName,
): string {
  const description = MCP_TOOL_DESCRIPTIONS[name];
  if (name === "preview_order") {
    return `${description} The confirmation ID is withheld from the model. Show the preview and wait for the user to approve it with the explicit order approval action.`;
  }
  if (name === "place_order") {
    return "This adapter never places orders. Order placement is available only through the authenticated explicit approval action after the user reviews the preview.";
  }
  return description;
}

function createAdapter<
  Name extends McpToolName,
  InputSchema extends z.ZodType,
  OutputSchema extends z.ZodType,
>(
  name: Name,
  inputSchema: InputSchema,
  outputSchema: OutputSchema,
  options: GeminiMcpToolOptions,
  executionCount: { value: number },
) {
  return tool<
    z.output<InputSchema>,
    unknown,
    Record<string, unknown>
  >({
    description: toolDescription(name),
    inputSchema,
    execute: async (input) => {
      const validated = inputSchema.safeParse(input);
      if (!validated.success) {
        return toolFailure(
          "INVALID_TOOL_INPUT",
          "The tool input is invalid. Retry with the documented fields.",
        );
      }
      if (!isRecord(validated.data)) {
        return toolFailure(
          "INVALID_TOOL_INPUT",
          "The tool input is invalid. Retry with the documented fields.",
        );
      }

      executionCount.value += 1;
      if (executionCount.value > options.maxExecutions) {
        return toolFailure(
          "TOOL_LIMIT_REACHED",
          "The request reached its tool-call limit. Continue without additional tool calls.",
        );
      }

      if (name === "place_order") {
        return toolFailure(
          "EXPLICIT_APPROVAL_REQUIRED",
          "Order placement requires the user to approve the displayed preview using the explicit approval action. Do not retry this tool call.",
        );
      }

      try {
        const result = await options.callTool(name, validated.data);
        const parsedOutput = outputSchema.safeParse(result.structuredContent);
        const parsed = parsedOutput.success
          ? adapterResultSchema.safeParse(parsedOutput.data)
          : null;
        if (!parsed?.success || (result.isError && parsed.data.ok)) {
          return toolFailure(
            "MCP_RESPONSE_INVALID",
            "The commerce service returned an invalid response.",
          );
        }
        if (!parsed.data.ok) return parsed.data;

        if (name === "preview_order") {
          const previewFields = z
            .object({
              confirmation_id: z.string(),
              expires_at: z.string().datetime(),
            })
            .passthrough()
            .safeParse(parsed.data.data);
          if (!previewFields.success) {
            return toolFailure(
              "MCP_RESPONSE_INVALID",
              "The commerce service returned an invalid order preview.",
            );
          }
          const {
            confirmation_id: confirmationId,
            ...browserPreviewFields
          } = previewFields.data;
          const browserPreviewResult =
            MCP_TOOL_BROWSER_PREVIEW_SCHEMA.safeParse(browserPreviewFields);
          if (!browserPreviewResult.success) {
            return toolFailure(
              "MCP_RESPONSE_INVALID",
              "The commerce service returned an invalid order preview.",
            );
          }
          const browserPreview: BrowserOrderPreview =
            browserPreviewResult.data;
          try {
            const handle = options.createApprovalHandle(
              confirmationId,
              previewFields.data.expires_at,
            );
            options.onOrderPreview({
              handle,
              preview: browserPreview,
              requiresHighValueApproval:
                browserPreview.total > HIGH_VALUE_ORDER_THRESHOLD,
            });
          } catch (error) {
            console.error(
              `Order approval handle creation failed (${safeErrorSummary(error)}).`,
            );
            return toolFailure(
              "APPROVAL_UNAVAILABLE",
              "The order preview is ready, but explicit approval is temporarily unavailable.",
            );
          }
          return {
            ok: true,
            data: {
              ...browserPreview,
              approval_required: true,
            },
          };
        }

        return parsed.data;
      } catch (error) {
        console.error(
          `MCP tool ${name} failed (${safeErrorSummary(error)}).`,
        );
        return toolFailure(
          "MCP_TOOL_UNAVAILABLE",
          "The commerce tool could not complete the request. Please try again.",
        );
      }
    },
  });
}

export function createGeminiMcpTools(options: GeminiMcpToolOptions) {
  const executionCount = { value: 0 };
  return {
    search_restaurants: createAdapter(
      "search_restaurants",
      MCP_TOOL_INPUT_SCHEMAS.search_restaurants,
      MCP_TOOL_OUTPUT_SCHEMAS.search_restaurants,
      options,
      executionCount,
    ),
    get_menu: createAdapter(
      "get_menu",
      MCP_TOOL_INPUT_SCHEMAS.get_menu,
      MCP_TOOL_OUTPUT_SCHEMAS.get_menu,
      options,
      executionCount,
    ),
    add_to_cart: createAdapter(
      "add_to_cart",
      MCP_TOOL_INPUT_SCHEMAS.add_to_cart,
      MCP_TOOL_OUTPUT_SCHEMAS.add_to_cart,
      options,
      executionCount,
    ),
    view_cart: createAdapter(
      "view_cart",
      MCP_TOOL_INPUT_SCHEMAS.view_cart,
      MCP_TOOL_OUTPUT_SCHEMAS.view_cart,
      options,
      executionCount,
    ),
    preview_order: createAdapter(
      "preview_order",
      MCP_TOOL_INPUT_SCHEMAS.preview_order,
      MCP_TOOL_OUTPUT_SCHEMAS.preview_order,
      options,
      executionCount,
    ),
    place_order: createAdapter(
      "place_order",
      MCP_TOOL_INPUT_SCHEMAS.place_order,
      MCP_TOOL_OUTPUT_SCHEMAS.place_order,
      options,
      executionCount,
    ),
    track_order: createAdapter(
      "track_order",
      MCP_TOOL_INPUT_SCHEMAS.track_order,
      MCP_TOOL_OUTPUT_SCHEMAS.track_order,
      options,
      executionCount,
    ),
    cancel_order: createAdapter(
      "cancel_order",
      MCP_TOOL_INPUT_SCHEMAS.cancel_order,
      MCP_TOOL_OUTPUT_SCHEMAS.cancel_order,
      options,
      executionCount,
    ),
  };
}
