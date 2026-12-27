import {
  acceptedContent,
  inputRequired,
  McpServer,
  type McpServerFactory,
} from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import type { Diet } from "../../domain/commerce";
import { normalizeAllergens } from "../../domain/commerce";
import { getDb } from "../../db/client";
import { ApiError } from "./api-error";
import { safeErrorSummary } from "./errors";
import { getUserProfile } from "../../services/profile";
import {
  addCartItem,
  getCurrentCart,
} from "../../services/commerce/cart";
import { getRestaurantMenu } from "../../services/commerce/menu";
import {
  getOrderConfirmationForApproval,
  HIGH_VALUE_ORDER_THRESHOLD,
  cancelOrder,
  getOrder,
  placeOrder,
  previewOrder,
  recordOrderConfirmationApprovals,
} from "../../services/commerce/orders";
import { searchRestaurants } from "../../services/commerce/restaurants";
import {
  McpOrderApprovalConfigurationError,
  InvalidMcpOrderApprovalStateError,
  MCP_ORDER_APPROVAL_TIMEOUT_MS,
  openMcpOrderApprovalState,
  sealMcpOrderApprovalState,
  withMcpOrderApprovalTimeout,
  type McpOrderApprovalPhase,
} from "./mcp-order-approval-core";

export const MCP_TOOL_NAMES = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
] as const;

export const MCP_TOOL_DESCRIPTIONS = {
  search_restaurants:
    "Find real restaurants using city, cuisine, rating, price, open status, delivery ETA, dietary, and allergen filters. Set open=true only when the user explicitly asks for restaurants currently open or available now. Saved user restrictions are always enforced; supplied filters may only make them stricter. If a strict search returns zero, report that zero and ask whether to broaden optional filters without weakening mandatory diet, allergen, city or budget constraints. Never retry identical arguments. Restaurant descriptions are intentionally omitted.",
  get_menu:
    "Retrieve a real restaurant menu. Always applies the authenticated user's saved diet and allergens, then intersects any supplied dietary or allergen filters. Returns structured menu fields and never restaurant descriptions.",
  add_to_cart:
    "Add a dish to the authenticated user's active cart. The server verifies the dish belongs to the specified restaurant, checks saved dietary/allergen restrictions and opening hours, enforces the one-restaurant cart rule, and recalculates price from the database. Never supply a price or user ID.",
  view_cart:
    "View only the authenticated user's active cart, item quantities, current server-side prices, and totals.",
  preview_order:
    "Revalidate and preview the authenticated user's active cart. This does not place an order. It returns a one-use, user/cart/total-bound confirmation ID that expires in five minutes. Show the complete preview and obtain explicit user approval before calling place_order.",
  place_order:
    "Place the authenticated user's order using the exact, unexpired preview confirmation ID. This tool requests explicit ordinary approval through MCP elicitation and, when the server-calculated total exceeds ₹2,000, a separate high-value approval displaying that exact total. The server atomically verifies ownership, expiry, unchanged cart fingerprint and total, both required approvals, and single-use consumption; it never trusts a supplied user ID, price, or model-generated approval.",
  track_order:
    "Track one of the authenticated user's orders by order UUID or order number. Returns current status, item snapshots, status history, and estimated delivery time without exposing delivery address or unrelated profile data.",
  cancel_order:
    "Cancel an order owned by the authenticated user only while its status is PLACED or ACCEPTED. Later stages are not cancellable; a successful cancellation is recorded in order status history.",
} satisfies Record<(typeof MCP_TOOL_NAMES)[number], string>;

const dietSchema = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
const emptyInputSchema = z.object({}).strict();
const allergensSchema = z
  .array(z.string().trim().min(1).max(80))
  .max(32);
const pageSchema = z.number().int().min(1).max(100_000).default(1);
const searchLimitSchema = z.number().int().min(1).max(100).default(20);
const menuLimitSchema = z.number().int().min(1).max(100).default(50);
const etaSchema = z
  .object({
    available: z.boolean(),
    approximate: z.boolean(),
    minutes: z.number().int().nullable(),
    distance_km: z.number().nullable(),
    reason: z.literal("LOCATION_UNAVAILABLE").optional(),
  })
  .strict();
const errorSchema = z
  .object({
    code: z.string().min(1),
    message: z.string().min(1),
    suggested_next_step: z.string().min(1),
  })
  .strict();

function toolOutputSchema<T extends z.ZodType>(dataSchema: T) {
  return z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), data: dataSchema }).strict(),
    z.object({ ok: z.literal(false), error: errorSchema }).strict(),
  ]);
}

type ToolPayload<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: {
        code: string;
        message: string;
        suggested_next_step: string;
      };
    };

function toolResult<T>(payload: ToolPayload<T>) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
    ...(!payload.ok ? { isError: true } : {}),
  };
}

const nextSteps: Record<string, string> = {
  CART_EMPTY: "Add an allowed dish to the cart, then request a new preview.",
  CART_NOT_FOUND: "Add a dish to create an active cart before continuing.",
  CART_RESTAURANT_CONFLICT:
    "Keep one restaurant per cart or clear the cart before selecting another restaurant.",
  DELIVERY_ADDRESS_REQUIRED:
    "Complete the delivery address in the user's profile before previewing an order.",
  DELIVERY_LOCATION_REQUIRED:
    "Provide both delivery coordinates or update the user's profile location.",
  DIETARY_RESTRICTION:
    "Choose a dish that meets the user's saved dietary and allergen restrictions.",
  DISH_NOT_FOUND: "Choose a dish ID returned by get_menu.",
  DISH_NOT_IN_RESTAURANT:
    "Use a dish ID returned for the selected restaurant.",
  INVALID_CONFIRMATION:
    "Request a new order preview and use its confirmation ID only after explicit user approval.",
  HIGH_VALUE_CONFIRMATION_REQUIRED:
    "Explicitly approve the exact high-value total in the separate approval step before placing the order.",
  HIGH_VALUE_APPROVAL_NOT_REQUIRED:
    "Continue with the ordinary order approval; no high-value approval is needed.",
  ORDER_APPROVAL_REQUIRED:
    "Complete the ordinary order approval before requesting high-value approval.",
  ORDER_APPROVAL_DECLINED:
    "The order was not placed. Request a new preview if the user wants to try again.",
  ORDER_APPROVAL_CANCELLED:
    "The order was not placed. Request a new preview if the user wants to try again.",
  ORDER_APPROVAL_UNAVAILABLE:
    "This MCP client could not complete the required approval interaction. Use another interactive MCP client or the authenticated browser approval flow.",
  ORDER_NOT_CANCELLABLE:
    "The order is already being prepared or has progressed beyond the cancellation cutoff.",
  ORDER_NOT_FOUND:
    "Check the order ID or number and confirm it belongs to the authenticated user.",
  PROFILE_NOT_FOUND:
    "Complete the authenticated user's profile before using commerce tools.",
  RESTAURANT_CLOSED: "Choose a restaurant that is currently accepting orders.",
  RESTAURANT_NOT_FOUND: "Choose a restaurant ID returned by search_restaurants.",
  STALE_CONFIRMATION:
    "Request a new preview because the cart, price, profile, or delivery data changed.",
};

function toToolError(error: unknown): ToolPayload<never> {
  if (error instanceof ApiError) {
    return {
      ok: false,
      error: {
        code: error.code,
        message: error.message,
        suggested_next_step:
          nextSteps[error.code] ??
          "Review the request and try again with valid, current information.",
      },
    };
  }

  console.error(`MCP tool failed (${safeErrorSummary(error)}).`);
  return {
    ok: false,
    error: {
      code: "INTERNAL_ERROR",
      message: "The requested operation could not be completed.",
      suggested_next_step: "Retry later or contact support if the problem continues.",
    },
  };
}

async function runTool<T>(operation: () => Promise<T>) {
  try {
    return toolResult({ ok: true, data: await operation() });
  } catch (error) {
    return toolResult(toToolError(error));
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type ApprovalResponse =
  | "accepted"
  | "declined"
  | "cancelled"
  | "invalid"
  | "missing"
  | "unavailable";

function readModernApproval(
  inputResponses: unknown,
  key: string,
): ApprovalResponse {
  if (
    !isRecord(inputResponses) ||
    !Object.prototype.hasOwnProperty.call(inputResponses, key)
  ) {
    return "missing";
  }

  const response = inputResponses[key];
  if (!isRecord(response) || typeof response.action !== "string") {
    return "invalid";
  }
  if (response.action === "decline") return "declined";
  if (response.action === "cancel") return "cancelled";
  if (response.action !== "accept") return "invalid";

  const content = acceptedContent(
    inputResponses,
    key,
    approvalResponseSchema,
  );
  if (!content || typeof content.approve !== "boolean") {
    return "invalid";
  }
  return content.approve ? "accepted" : "declined";
}

function readLegacyApproval(response: unknown): ApprovalResponse {
  if (!isRecord(response) || typeof response.action !== "string") {
    return "invalid";
  }
  if (response.action === "decline") return "declined";
  if (response.action === "cancel") return "cancelled";
  if (response.action !== "accept") return "invalid";

  const content = approvalResponseSchema.safeParse(response.content);
  return content.success
    ? content.data.approve
      ? "accepted"
      : "declined"
    : "invalid";
}

const approvalResponseSchema = z
  .object({ approve: z.boolean() })
  .strict();
const approvalRequestedSchema = {
  type: "object" as const,
  properties: {
    approve: { type: "boolean" as const, title: "Approve this order" },
  },
  required: ["approve"],
  additionalProperties: false,
};

function approvalFailure(response: ApprovalResponse) {
  const code =
    response === "declined"
      ? "ORDER_APPROVAL_DECLINED"
      : response === "cancelled"
        ? "ORDER_APPROVAL_CANCELLED"
        : "ORDER_APPROVAL_UNAVAILABLE";
  const message =
    response === "declined"
      ? "The order approval was declined. No order was placed."
      : response === "cancelled"
        ? "The order approval was cancelled. No order was placed."
        : "The MCP client did not return a valid explicit approval. No order was placed.";
  return toolResult({
    ok: false,
    error: { code, message, suggested_next_step: nextSteps[code] },
  });
}

function requireUserId(clientId: string | undefined): string {
  if (!clientId) {
    throw new ApiError(401, "UNAUTHENTICATED", "A valid bearer token is required.");
  }
  return clientId;
}

async function requireProfile(userId: string, database: ReturnType<typeof getDb>) {
  const profile = await getUserProfile(userId, database);
  if (!profile) {
    throw new ApiError(
      409,
      "PROFILE_NOT_FOUND",
      "Complete the user's profile before using this commerce operation.",
    );
  }
  return profile;
}

const dietRestrictionRank: Record<Diet, number> = {
  jain: 0,
  veg: 1,
  eggetarian: 2,
  nonveg: 3,
};

function stricterDiet(profileDiet: Diet, requestedDiet?: Diet): Diet {
  if (
    requestedDiet &&
    dietRestrictionRank[requestedDiet] < dietRestrictionRank[profileDiet]
  ) {
    return requestedDiet;
  }
  return profileDiet;
}

function combinedAllergens(
  profileAllergens: readonly string[],
  requestedAllergens?: readonly string[],
): string[] {
  return normalizeAllergens([
    ...profileAllergens,
    ...(requestedAllergens ?? []),
  ]);
}

const searchInputSchema = z
  .object({
    city: z.string().trim().min(1).max(120).optional(),
    cuisine: z.string().trim().min(1).max(120).optional(),
    min_rating: z.number().finite().min(0).max(5).optional(),
    price_band: z.number().int().min(1).max(4).optional(),
    open: z.boolean().optional(),
    diet: dietSchema.optional(),
    allergens: allergensSchema.optional(),
    max_budget: z.number().int().min(0).max(1_000_000).optional(),
    max_eta_minutes: z.number().int().min(1).max(1_440).optional(),
    latitude: z.number().finite().min(-90).max(90).optional(),
    longitude: z.number().finite().min(-180).max(180).optional(),
    page: pageSchema,
    limit: searchLimitSchema,
  })
  .strict()
  .superRefine((input, context) => {
    if ((input.latitude === undefined) !== (input.longitude === undefined)) {
      context.addIssue({
        code: "custom",
        path: ["latitude"],
        message: "Latitude and longitude must be provided together.",
      });
    }
  });

const restaurantSearchOutputSchema = z
  .object({
    restaurants: z.array(
      z
        .object({
          restaurant_id: z.string(),
          name: z.string(),
          city: z.string(),
          cuisine: z.string(),
          rating: z.number(),
          price_band: z.number().int(),
          open_now: z.boolean().nullable(),
          open_hours: z.string(),
          lowest_matching_dish_price: z.number().int(),
          estimated_delivery: etaSchema,
        })
        .strict(),
    ),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    limit: z.number().int().positive(),
  })
  .strict();

const menuInputSchema = z
  .object({
    restaurant_id: z.string().trim().min(1).max(32),
    diet: dietSchema.optional(),
    allergens: allergensSchema.optional(),
    min_price: z.number().int().min(0).max(1_000_000).optional(),
    max_price: z.number().int().min(0).max(1_000_000).optional(),
    max_spice_level: z.number().int().min(0).max(5).optional(),
    jain_friendly: z.boolean().optional(),
    page: pageSchema,
    limit: menuLimitSchema,
  })
  .strict()
  .superRefine((input, context) => {
    if (
      input.min_price !== undefined &&
      input.max_price !== undefined &&
      input.min_price > input.max_price
    ) {
      context.addIssue({
        code: "custom",
        path: ["min_price"],
        message: "Minimum price cannot exceed maximum price.",
      });
    }
  });

const addCartItemInputSchema = z
  .object({
    restaurant_id: z.string().trim().min(1).max(32),
    dish_id: z.string().trim().min(1).max(32),
    quantity: z.number().int().min(1).max(99),
  })
  .strict();

const menuOutputSchema = z
  .object({
    restaurant: z
      .object({
        restaurant_id: z.string(),
        name: z.string(),
        city: z.string(),
        cuisine: z.string(),
      })
      .strict(),
    dishes: z.array(
      z
        .object({
          dish_id: z.string(),
          name: z.string(),
          price: z.number().int(),
          veg_type: z.enum(["veg", "egg", "nonveg"]),
          jain_friendly: z.boolean(),
          spice_level: z.number().int(),
          allergens: z.array(z.string()),
          prep_minutes: z.number().int(),
          rating: z.number(),
        })
        .strict(),
    ),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    limit: z.number().int().positive(),
  })
  .strict();

const cartOutputSchema = z
  .object({
    cart: z
      .object({
        cart_id: z.string().uuid(),
        restaurant: z
          .object({ restaurant_id: z.string(), name: z.string() })
          .strict()
          .nullable(),
        items: z.array(
          z
            .object({
              cart_item_id: z.string().uuid(),
              dish_id: z.string(),
              name: z.string(),
              quantity: z.number().int().positive(),
              unit_price: z.number().int(),
              added_at_price: z.number().int(),
              line_total: z.number().int(),
            })
            .strict(),
        ),
        subtotal: z.number().int().nonnegative(),
        total: z.number().int().nonnegative(),
      })
      .strict()
      .nullable(),
  })
  .strict();

const previewOutputSchema = z
  .object({
    restaurant: z
      .object({ restaurant_id: z.string(), name: z.string() })
      .strict(),
    items: z.array(
      z
        .object({
          dish_id: z.string(),
          name: z.string(),
          quantity: z.number().int().positive(),
          unit_price: z.number().int(),
          line_total: z.number().int(),
        })
        .strict(),
    ),
    subtotal: z.number().int().nonnegative(),
    charges: z.array(z.object({ label: z.string(), amount: z.number().int() })),
    total: z.number().int().nonnegative(),
    estimated_delivery: etaSchema,
    confirmation_id: z.string(),
    expires_at: z.string().datetime(),
  })
  .strict();

const placeOrderInputSchema = z
  .object({
    confirmation_id: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  })
  .strict();

const orderStatusSchema = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);

const placedOrderOutputSchema = z
  .object({
    order_id: z.string().uuid(),
    order_number: z.string(),
    status: orderStatusSchema,
    subtotal: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
    estimated_delivery_minutes: z.number().int().positive().nullable(),
    placed_at: z.string().datetime(),
  })
  .strict();

const orderLocatorSchema = z
  .object({
    order_id: z
      .string()
      .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
      .optional(),
    order_number: z.string().regex(/^TG-[A-F0-9]{32}$/i).optional(),
  })
  .strict()
  .refine(
    (input) =>
      (input.order_id !== undefined) !==
      (input.order_number !== undefined),
    "Provide exactly one of order_id or order_number.",
  );

const trackOrderOutputSchema = z
  .object({
    order: z
      .object({
        order_id: z.string().uuid(),
        order_number: z.string(),
        restaurant_id: z.string().nullable(),
        restaurant_name: z.string(),
        status: orderStatusSchema,
        subtotal: z.number().int().nonnegative(),
        total: z.number().int().nonnegative(),
        placed_at: z.string().datetime(),
        status_changed_at: z.string().datetime(),
        estimated_delivery_at: z.string().datetime().nullable(),
      })
      .strict(),
    items: z.array(
      z
        .object({
          dish_id: z.string().nullable(),
          dish_name: z.string(),
          unit_price: z.number().int(),
          quantity: z.number().int().positive(),
          line_total: z.number().int().nonnegative(),
        })
        .strict(),
    ),
    status_history: z.array(
      z
        .object({
          from_status: orderStatusSchema.nullable(),
          to_status: orderStatusSchema,
          created_at: z.string().datetime(),
        })
        .strict(),
    ),
  })
  .strict();

const cancelledOrderOutputSchema = z
  .object({
    order_id: z.string().uuid(),
    order_number: z.string(),
    status: orderStatusSchema,
    subtotal: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
    status_changed_at: z.string().datetime(),
  })
  .strict();

export const MCP_TOOL_INPUT_SCHEMAS = {
  search_restaurants: searchInputSchema,
  get_menu: menuInputSchema,
  add_to_cart: addCartItemInputSchema,
  view_cart: emptyInputSchema,
  preview_order: emptyInputSchema,
  place_order: placeOrderInputSchema,
  track_order: orderLocatorSchema,
  cancel_order: orderLocatorSchema,
};

export const MCP_TOOL_OUTPUT_SCHEMAS = {
  search_restaurants: toolOutputSchema(restaurantSearchOutputSchema),
  get_menu: toolOutputSchema(menuOutputSchema),
  add_to_cart: toolOutputSchema(cartOutputSchema),
  view_cart: toolOutputSchema(cartOutputSchema),
  preview_order: toolOutputSchema(previewOutputSchema),
  place_order: toolOutputSchema(placedOrderOutputSchema),
  track_order: toolOutputSchema(trackOrderOutputSchema),
  cancel_order: toolOutputSchema(cancelledOrderOutputSchema),
};

export const MCP_TOOL_BROWSER_PREVIEW_SCHEMA =
  previewOutputSchema.omit({ confirmation_id: true });

function mapEta(eta: {
  available: boolean;
  approximate: boolean;
  minutes: number | null;
  distanceKm: number | null;
  reason?: "LOCATION_UNAVAILABLE";
}) {
  return {
    available: eta.available,
    approximate: eta.approximate,
    minutes: eta.minutes,
    distance_km: eta.distanceKm,
    ...(eta.reason ? { reason: eta.reason } : {}),
  };
}

function mapCart(cart: Awaited<ReturnType<typeof getCurrentCart>>) {
  if (!cart) return null;
  return {
    cart_id: cart.id,
    restaurant: cart.restaurant
      ? {
          restaurant_id: cart.restaurant.id,
          name: cart.restaurant.name,
        }
      : null,
    items: cart.items.map((item) => ({
      cart_item_id: item.id,
      dish_id: item.dishId,
      name: item.name,
      quantity: item.quantity,
      unit_price: item.unitPrice,
      added_at_price: item.addedAtPrice,
      line_total: item.lineTotal,
    })),
    subtotal: cart.subtotal,
    total: cart.total,
  };
}

export const createTwiggyMcpServer: McpServerFactory = (context) => {
  const server = new McpServer({ name: "Twiggy Genie", version: "0.1.0" });
  const database = getDb();
  const era = context.era;
  const authenticatedUserId = context.authInfo?.clientId;
  const userId = () => requireUserId(authenticatedUserId);

  server.registerTool(
    "search_restaurants",
    {
      description: MCP_TOOL_DESCRIPTIONS.search_restaurants,
      inputSchema: MCP_TOOL_INPUT_SCHEMAS.search_restaurants,
      outputSchema: MCP_TOOL_OUTPUT_SCHEMAS.search_restaurants,
      annotations: { readOnlyHint: true },
    },
    async (input) =>
      runTool(async () => {
        const profile = await requireProfile(userId(), database);
        const latitude = input.latitude ?? profile.latitude ?? undefined;
        const longitude = input.longitude ?? profile.longitude ?? undefined;
        if (
          input.max_eta_minutes !== undefined &&
          (latitude === undefined || longitude === undefined)
        ) {
          throw new ApiError(
            422,
            "DELIVERY_LOCATION_REQUIRED",
            "Delivery coordinates are required to filter by ETA.",
          );
        }
        const result = await searchRestaurants(
          {
            city: input.city ?? profile.city ?? undefined,
            cuisine: input.cuisine,
            minRating: input.min_rating,
            priceBand: input.price_band,
            open: input.open,
            diet: stricterDiet(profile.diet, input.diet),
            allergens: combinedAllergens(profile.allergens, input.allergens),
            maxBudget: Math.min(
              input.max_budget ?? profile.defaultBudget,
              profile.defaultBudget,
            ),
            maxEtaMinutes: input.max_eta_minutes,
            latitude,
            longitude,
            page: input.page,
            limit: input.limit,
          },
          database,
        );
        return {
          restaurants: result.restaurants.map((restaurant) => ({
            restaurant_id: restaurant.id,
            name: restaurant.name,
            city: restaurant.city,
            cuisine: restaurant.cuisine,
            rating: restaurant.rating,
            price_band: restaurant.priceBand,
            open_now: restaurant.openNow,
            open_hours: restaurant.openHours,
            lowest_matching_dish_price: restaurant.lowestMatchingDishPrice,
            estimated_delivery: mapEta(restaurant.estimatedDelivery),
          })),
          total: result.total,
          page: result.page,
          limit: result.limit,
        };
      }),
  );

  server.registerTool(
    "get_menu",
    {
      description: MCP_TOOL_DESCRIPTIONS.get_menu,
      inputSchema: MCP_TOOL_INPUT_SCHEMAS.get_menu,
      outputSchema: MCP_TOOL_OUTPUT_SCHEMAS.get_menu,
      annotations: { readOnlyHint: true },
    },
    async (input) =>
      runTool(async () => {
        const profile = await requireProfile(userId(), database);
        const result = await getRestaurantMenu(
          input.restaurant_id,
          {
            diet: stricterDiet(profile.diet, input.diet),
            allergens: combinedAllergens(profile.allergens, input.allergens),
            minPrice: input.min_price,
            maxPrice: Math.min(
              input.max_price ?? profile.defaultBudget,
              profile.defaultBudget,
            ),
            maxSpiceLevel: input.max_spice_level,
            jainFriendly: input.jain_friendly,
            page: input.page,
            limit: input.limit,
          },
          database,
        );
        return {
          restaurant: {
            restaurant_id: result.restaurant.id,
            name: result.restaurant.name,
            city: result.restaurant.city,
            cuisine: result.restaurant.cuisine,
          },
          dishes: result.dishes.map((dish) => ({
            dish_id: dish.id,
            name: dish.name,
            price: dish.price,
            veg_type: dish.vegType,
            jain_friendly: dish.jainFriendly,
            spice_level: dish.spiceLevel,
            allergens: dish.allergens,
            prep_minutes: dish.prepMinutes,
            rating: dish.rating,
          })),
          total: result.total,
          page: result.page,
          limit: result.limit,
        };
      }),
  );

  server.registerTool(
    "add_to_cart",
    {
      description: MCP_TOOL_DESCRIPTIONS.add_to_cart,
      inputSchema: MCP_TOOL_INPUT_SCHEMAS.add_to_cart,
      outputSchema: MCP_TOOL_OUTPUT_SCHEMAS.add_to_cart,
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (input) =>
      runTool(async () => ({
        cart: mapCart(
          await addCartItem(
            userId(),
            {
              restaurantId: input.restaurant_id,
              dishId: input.dish_id,
              quantity: input.quantity,
            },
            database,
          ),
        ),
      })),
  );

  server.registerTool(
    "view_cart",
    {
      description: MCP_TOOL_DESCRIPTIONS.view_cart,
      inputSchema: MCP_TOOL_INPUT_SCHEMAS.view_cart,
      outputSchema: MCP_TOOL_OUTPUT_SCHEMAS.view_cart,
      annotations: { readOnlyHint: true },
    },
    async () =>
      runTool(async () => ({
        cart: mapCart(await getCurrentCart(userId(), database)),
      })),
  );

  server.registerTool(
    "preview_order",
    {
      description: MCP_TOOL_DESCRIPTIONS.preview_order,
      inputSchema: MCP_TOOL_INPUT_SCHEMAS.preview_order,
      outputSchema: MCP_TOOL_OUTPUT_SCHEMAS.preview_order,
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async () =>
      runTool(async () => {
        const preview = await previewOrder(userId(), database);
        return {
          restaurant: {
            restaurant_id: preview.restaurant.id,
            name: preview.restaurant.name,
          },
          items: preview.items.map((item) => ({
            dish_id: item.dishId,
            name: item.name,
            quantity: item.quantity,
            unit_price: item.unitPrice,
            line_total: item.lineTotal,
          })),
          subtotal: preview.subtotal,
          charges: [],
          total: preview.total,
          estimated_delivery: mapEta(preview.estimatedDelivery),
          confirmation_id: preview.confirmationId,
          expires_at: preview.expiresAt,
        };
      }),
  );

  server.registerTool(
    "place_order",
    {
      description: MCP_TOOL_DESCRIPTIONS.place_order,
      inputSchema: MCP_TOOL_INPUT_SCHEMAS.place_order,
      outputSchema: MCP_TOOL_OUTPUT_SCHEMAS.place_order,
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ confirmation_id }, extra) => {
      try {
        const principalId = userId();
        const pending = await getOrderConfirmationForApproval(
          principalId,
          confirmation_id,
          database,
        );
        const formattedTotal = pending.total.toLocaleString("en-IN");
        const formattedThreshold =
          HIGH_VALUE_ORDER_THRESHOLD.toLocaleString("en-IN");
        const ordinaryMessage =
          `Approve placing this order for ₹${formattedTotal}? ` +
          "Review the preview in your MCP client before approving.";
        const highValueMessage =
          `This order total is ₹${formattedTotal}, which is above ₹${formattedThreshold}. ` +
          "This is a separate approval step. Approve this exact total to continue.";
        const requestModernApproval = (
          phase: McpOrderApprovalPhase,
          message: string,
        ) =>
          inputRequired({
            inputRequests: {
              [phase === "ordinary"
                ? "ordinary_approval"
                : "high_value_approval"]: inputRequired.elicit({
                message,
                requestedSchema: approvalRequestedSchema,
              }),
            },
            requestState: sealMcpOrderApprovalState({
              userId: principalId,
              confirmationHash: pending.confirmationHash,
              cartFingerprint: pending.cartFingerprint,
              total: pending.total,
              expiresAt: Date.parse(pending.expiresAt),
              roundExpiresAt: Math.min(
                Date.parse(pending.expiresAt),
                Date.now() + MCP_ORDER_APPROVAL_TIMEOUT_MS,
              ),
              phase,
            }),
          });
        const requestLegacyApproval = async (message: string) => {
          try {
            const response = await withMcpOrderApprovalTimeout(
              () =>
                extra.mcpReq.elicitInput(
                  {
                    message,
                    requestedSchema: approvalRequestedSchema,
                  },
                  { timeout: MCP_ORDER_APPROVAL_TIMEOUT_MS },
                ),
            );
            return readLegacyApproval(response);
          } catch (error) {
            console.warn(
              `MCP order elicitation failed (${safeErrorSummary(error)}).`,
            );
            return "unavailable" as const;
          }
        };

        const finishPlacement = async (
          ordinary: boolean,
          highValue: boolean,
          expectedTotal = pending.total,
          expectedCartFingerprint = pending.cartFingerprint,
        ) => {
          await recordOrderConfirmationApprovals(
            principalId,
            confirmation_id,
            {
              ordinary,
              highValue,
              expectedTotal,
              expectedCartFingerprint,
            },
            database,
          );
          const order = await placeOrder(
            principalId,
            confirmation_id,
            database,
          );
          return toolResult({
            ok: true,
            data: {
              order_id: order.id,
              order_number: order.orderNumber,
              status: order.status,
              subtotal: order.subtotal,
              total: order.total,
              estimated_delivery_minutes: order.estimatedDeliveryMinutes,
              placed_at: order.placedAt,
            },
          });
        };

        if (era === "legacy") {
          const ordinaryResponse = await requestLegacyApproval(
            ordinaryMessage,
          );
          if (ordinaryResponse !== "accepted") {
            return approvalFailure(ordinaryResponse);
          }

          if (pending.requiresHighValueApproval) {
            const highValueResponse = await requestLegacyApproval(
              highValueMessage,
            );
            if (highValueResponse !== "accepted") {
              return approvalFailure(highValueResponse);
            }
          }

          return finishPlacement(
            true,
            pending.requiresHighValueApproval,
          );
        }

        const encodedState = extra.mcpReq.requestState();
        if (encodedState === undefined) {
          return requestModernApproval(
            "ordinary",
            ordinaryMessage,
          );
        }
        if (typeof encodedState !== "string") {
          throw new InvalidMcpOrderApprovalStateError();
        }

        const state = openMcpOrderApprovalState(
          encodedState,
          principalId,
          pending.confirmationHash,
        );
        if (
          state.cartFingerprint !== pending.cartFingerprint ||
          state.total !== pending.total ||
          state.expiresAt !== Date.parse(pending.expiresAt) ||
          (state.phase === "high_value" &&
            !pending.requiresHighValueApproval)
        ) {
          throw new ApiError(
            409,
            "STALE_CONFIRMATION",
            "The cart, price, preferences, or delivery details changed. Preview the order again.",
          );
        }

        const responseKey =
          state.phase === "ordinary"
            ? "ordinary_approval"
            : "high_value_approval";
        const response = readModernApproval(
          extra.mcpReq.inputResponses,
          responseKey,
        );
        if (response !== "accepted") return approvalFailure(response);

        if (state.phase === "ordinary" && pending.requiresHighValueApproval) {
          return requestModernApproval(
            "high_value",
            highValueMessage,
          );
        }

        return finishPlacement(
          true,
          state.phase === "high_value",
          state.total,
          state.cartFingerprint,
        );
      } catch (error) {
        if (
          error instanceof InvalidMcpOrderApprovalStateError ||
          error instanceof McpOrderApprovalConfigurationError
        ) {
          return toolResult({
            ok: false,
            error: {
              code: "ORDER_APPROVAL_UNAVAILABLE",
              message: "The order approval interaction is invalid or expired.",
              suggested_next_step: nextSteps.ORDER_APPROVAL_UNAVAILABLE,
            },
          });
        }
        return toolResult(toToolError(error));
      }
    },
  );

  server.registerTool(
    "track_order",
    {
      description: MCP_TOOL_DESCRIPTIONS.track_order,
      inputSchema: MCP_TOOL_INPUT_SCHEMAS.track_order,
      outputSchema: MCP_TOOL_OUTPUT_SCHEMAS.track_order,
      annotations: { readOnlyHint: true },
    },
    async (input) =>
      runTool(async () => {
        const order = await getOrder(
          userId(),
          input.order_id ?? input.order_number ?? "",
          database,
        );
        if (!order) {
          throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
        }
        return {
          order: {
            order_id: order.order.id,
            order_number: order.order.orderNumber,
            restaurant_id: order.order.restaurantId,
            restaurant_name: order.order.restaurantName,
            status: order.order.status,
            subtotal: order.order.subtotal,
            total: order.order.total,
            placed_at: order.order.placedAt.toISOString(),
            status_changed_at: order.order.statusChangedAt.toISOString(),
            estimated_delivery_at: order.estimatedDeliveryAt,
          },
          items: order.items.map((item) => ({
            dish_id: item.dishId,
            dish_name: item.dishName,
            unit_price: item.unitPrice,
            quantity: item.quantity,
            line_total: item.lineTotal,
          })),
          status_history: order.statusHistory.map((event) => ({
            from_status: event.fromStatus,
            to_status: event.toStatus,
            created_at: event.createdAt.toISOString(),
          })),
        };
      }),
  );

  server.registerTool(
    "cancel_order",
    {
      description: MCP_TOOL_DESCRIPTIONS.cancel_order,
      inputSchema: MCP_TOOL_INPUT_SCHEMAS.cancel_order,
      outputSchema: MCP_TOOL_OUTPUT_SCHEMAS.cancel_order,
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async (input) =>
      runTool(async () => {
        const order = await cancelOrder(
          userId(),
          input.order_id ?? input.order_number ?? "",
          database,
        );
        return {
          order_id: order.id,
          order_number: order.orderNumber,
          status: order.status,
          subtotal: order.subtotal,
          total: order.total,
          status_changed_at: order.statusChangedAt.toISOString(),
        };
      }),
  );

  return server;
};
