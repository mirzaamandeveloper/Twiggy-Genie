import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { getDb, getPool, closeDatabasePool } from "../../db/client";
import {
  carts,
  dishes,
  mcpTokens,
  orderConfirmations,
  orders,
  restaurants,
  userProfiles,
  users,
} from "../../db/schema";
import { hashOpaqueToken } from "../../lib/server/security";
import {
  createMcpToken,
  createShortLivedMcpToken,
  EVALUATION_TOKEN_LIFETIME_MS,
  createEvaluationUserAndToken,
  revokeMcpToken,
  revokeMcpTokens,
  resolveMcpToken,
} from "../../services/auth";
import { updateUserProfile } from "../../services/profile";
import { approveOrderConfirmation } from "../../services/commerce/orders";
import { MCP_TOOL_NAMES } from "../../lib/server/mcp-tools";
import { POST as mcpPost } from "../../app/mcp/route";
import { createAuthenticatedMcpClient } from "../../lib/server/mcp-client";

const originalNodeEnv = process.env.NODE_ENV;
if (originalNodeEnv === "test") Reflect.deleteProperty(process.env, "NODE_ENV");
loadEnvConfig(process.cwd(), true);
Reflect.set(process.env, "NODE_ENV", "test");
const originalAuthSecret = process.env.AUTH_SECRET;
Reflect.set(
  process.env,
  "AUTH_SECRET",
  "mcp-integration-test-secret-with-at-least-thirty-two-bytes",
);

const originalEnvironment = {
  appUrl: process.env.APP_URL,
  allowedHosts: process.env.MCP_ALLOWED_HOSTS,
  allowedOrigins: process.env.MCP_ALLOWED_ORIGINS,
};
Reflect.set(process.env, "APP_URL", "http://localhost:3000");
Reflect.set(process.env, "MCP_ALLOWED_HOSTS", "localhost");
Reflect.set(process.env, "MCP_ALLOWED_ORIGINS", "http://localhost:3000");

const database = getDb("test");
const createdUserIds = new Set<string>();
let originalRestaurant:
  | { openHours: string; isOpen: boolean }
  | undefined;
let fixtureDishId: string;
let fixtureDishPrice: number | undefined;
let testOpenHours: string;

type ElicitationAction = "accept" | "decline" | "cancel";

interface ElicitationControl {
  action: ElicitationAction;
  messages: string[];
  actions?: ElicitationAction[];
}

function formatTime(minutes: number): string {
  const normalized = ((minutes % 1_440) + 1_440) % 1_440;
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(
    normalized % 60,
  ).padStart(2, "0")}`;
}

function currentIndiaMinute(): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  return (
    Number(parts.find((part) => part.type === "hour")?.value) * 60 +
    Number(parts.find((part) => part.type === "minute")?.value)
  );
}

async function createEvaluationClient(
  label: string,
  allergens: string[] = [],
  negotiationMode: "auto" | "legacy" = "auto",
  elicitation?: ElicitationControl,
): Promise<{
  client: Client;
  token: string;
  userId: string;
  elicitation?: ElicitationControl;
}> {
  const token = await createEvaluationUserAndToken(
    {
      diet: "veg",
      allergens,
      city: "Bengaluru",
      budget: 1_000,
    },
    database,
  );
  const principal = await resolveMcpToken(token, database);
  if (!principal) throw new Error("The generated MCP test token did not resolve.");
  createdUserIds.add(principal.id);
  await updateUserProfile(
    principal.id,
    {
      fullName: `MCP ${label} ${randomUUID()}`,
      city: "Bengaluru",
      address: "MCP Integration Test Address",
      latitude: 12.9716,
      longitude: 77.5946,
      defaultBudget: 1_000,
    },
    database,
  );

  const transport = new StreamableHTTPClientTransport(
    new URL("http://localhost:3000/mcp"),
    {
      authProvider: { token: async () => token },
      requestInit: {
        headers: { Origin: "http://localhost:3000" },
      },
      fetch: async (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("host", new URL(input instanceof Request ? input.url : input).host);
        const request = new Request(input, { ...init, headers });
        if (request.method === "POST") return mcpPost(request);
        return new Response(null, { status: 405 });
      },
    },
  );
  const client = new Client(
    { name: `twiggy-${label}`, version: "1.0.0" },
    {
      versionNegotiation: { mode: negotiationMode },
      ...(elicitation
        ? {
            capabilities: { elicitation: { form: {} } },
            inputRequired: { autoFulfill: true, maxRounds: 3 },
          }
        : {}),
    },
  );
  if (elicitation) {
    client.setRequestHandler("elicitation/create", async (request) => {
      elicitation.messages.push(request.params.message);
      const action = elicitation.actions?.shift() ?? elicitation.action;
      if (action === "accept") {
        return { action: "accept", content: { approve: true } };
      }
      return { action };
    });
  }
  await client.connect(transport);
  return { client, token, userId: principal.id, elicitation };
}

function structured<T>(result: {
  isError?: boolean;
  structuredContent?: unknown;
}): T {
  expect(result.structuredContent).toBeDefined();
  return result.structuredContent as T;
}

async function invoke<T>(
  client: Client,
  name: string,
  args?: Record<string, unknown>,
): Promise<T> {
  return structured<T>(
    await client.callTool({
      name,
      ...(args ? { arguments: args } : {}),
    }),
  );
}

async function expectMcpCallFailure(
  call: () => Promise<{ isError?: boolean }>,
): Promise<void> {
  let failed = false;
  try {
    failed = (await call()).isError === true;
  } catch (error) {
    failed = error instanceof Error;
  }
  expect(failed).toBe(true);
}

interface ToolSuccess<T> {
  ok: true;
  data: T;
}

interface ToolFailure {
  ok: false;
  error: { code: string; message: string; suggested_next_step: string };
}

describe("P3 MCP test-database integration", () => {
  beforeAll(async () => {
    expect(process.env.TEST_DATABASE_URL).toBeTruthy();
    expect(process.env.NODE_ENV).toBe("test");
    const health = await getPool("test").query("SELECT 1 AS ok");
    expect(health.rows[0]?.ok).toBe(1);

    const [restaurant] = await database
      .select({ openHours: restaurants.openHours, isOpen: restaurants.isOpen })
      .from(restaurants)
      .where(eq(restaurants.id, "R002"));
    if (!restaurant) throw new Error("The seeded R002 test fixture is missing.");
    originalRestaurant = restaurant;

    const candidates = await database
      .select({
        id: dishes.id,
        price: dishes.price,
        vegType: dishes.vegType,
        allergens: dishes.allergens,
        allergenDataComplete: dishes.allergenDataComplete,
      })
      .from(dishes)
      .where(eq(dishes.restaurantId, "R002"));
    const fixtureDish = candidates.find(
      (dish) =>
        dish.vegType === "veg" &&
        dish.price <= 1_000 &&
        dish.allergenDataComplete &&
        !dish.allergens.includes("peanut"),
    );
    if (!fixtureDish) {
      throw new Error("No safe vegetarian R002 dish is available in the test seed.");
    }
    fixtureDishId = fixtureDish.id;
    fixtureDishPrice = fixtureDish.price;

    const minute = currentIndiaMinute();
    testOpenHours = `${formatTime(minute - 300)}-${formatTime(minute + 300)}`;
    await database
      .update(restaurants)
      .set({
        openHours: testOpenHours,
        isOpen: true,
      })
      .where(eq(restaurants.id, "R002"));
  });

  afterAll(async () => {
    if (createdUserIds.size > 0) {
      await database
        .delete(orders)
        .where(inArray(orders.userId, [...createdUserIds]));
      await database
        .delete(carts)
        .where(inArray(carts.userId, [...createdUserIds]));
      await database.delete(users).where(inArray(users.id, [...createdUserIds]));
    }
    if (originalRestaurant) {
      await database
        .update(restaurants)
        .set(originalRestaurant)
        .where(eq(restaurants.id, "R002"));
    }
    if (fixtureDishPrice !== undefined) {
      await database
        .update(dishes)
        .set({ price: fixtureDishPrice })
        .where(eq(dishes.id, fixtureDishId));
    }
    await closeDatabasePool("test");
    for (const [name, value] of Object.entries({
      APP_URL: originalEnvironment.appUrl,
      MCP_ALLOWED_HOSTS: originalEnvironment.allowedHosts,
      MCP_ALLOWED_ORIGINS: originalEnvironment.allowedOrigins,
      AUTH_SECRET: originalAuthSecret,
    })) {
      if (value === undefined) Reflect.deleteProperty(process.env, name);
      else Reflect.set(process.env, name, value);
    }
    if (originalNodeEnv === undefined) {
      Reflect.deleteProperty(process.env, "NODE_ENV");
    } else {
      Reflect.set(process.env, "NODE_ENV", originalNodeEnv);
    }
  });

  it(
    "uses the official Streamable HTTP client and exposes exactly eight safe tools",
    async () => {
      const { client, token } = await createEvaluationClient("tools", ["peanut"]);
      try {
        expect(client.getProtocolEra()).toBe("modern");
        const toolList = await client.listTools();
        expect(toolList.tools.map(({ name }) => name).sort()).toEqual(
          [...MCP_TOOL_NAMES].sort(),
        );
        expect(
          toolList.tools.every(
            (tool) =>
              Boolean(tool.description) &&
              Boolean(tool.inputSchema) &&
              Boolean(tool.outputSchema),
          ),
        ).toBe(true);

        const [storedToken] = await database
          .select({ tokenHash: mcpTokens.tokenHash })
          .from(mcpTokens)
          .where(eq(mcpTokens.tokenHash, hashOpaqueToken(token)));
        expect(storedToken?.tokenHash).toBe(hashOpaqueToken(token));
        expect(storedToken?.tokenHash).not.toBe(token);

        const menu = await invoke<
          ToolSuccess<{
            dishes: Array<{ dish_id: string; veg_type: string; allergens: string[] }>;
          }>
        >(client, "get_menu", {
          restaurant_id: "R002",
          diet: "nonveg",
          allergens: [],
          limit: 100,
        });
        expect(menu.ok).toBe(true);
        expect(menu.data.dishes.every((dish) => dish.veg_type === "veg")).toBe(
          true,
        );
        expect(
          menu.data.dishes.every(
            (dish) => !dish.allergens.includes("peanut"),
          ),
        ).toBe(true);
        expect(
          JSON.stringify(menu).toLowerCase().includes("description"),
        ).toBe(false);

        const search = await invoke<
          ToolSuccess<{
            restaurants: Array<{
              lowest_matching_dish_price: number;
            }>;
          }>
        >(client, "search_restaurants", {
          city: "Bengaluru",
          diet: "nonveg",
          max_budget: 1_500,
          limit: 100,
        });
        expect(search.ok).toBe(true);
        expect(
          search.data.restaurants.every(
            (restaurant) => restaurant.lowest_matching_dish_price <= 1_000,
          ),
        ).toBe(true);
        expect(
          JSON.stringify(search).toLowerCase().includes("description"),
        ).toBe(false);

        await expectMcpCallFailure(() =>
          client.callTool({ name: "unknown_tool", arguments: {} }),
        );
        await expectMcpCallFailure(() =>
          client.callTool({
            name: "search_restaurants",
            arguments: { diet: "carnivore" },
          }),
        );
        await expectMcpCallFailure(() =>
          client.callTool({
            name: "add_to_cart",
            arguments: {
              restaurant_id: "R002",
              dish_id: fixtureDishId,
              quantity: 1,
              user_id: "another-user",
            },
          }),
        );
        const unchangedCart = await invoke<
          ToolSuccess<{ cart: unknown | null }>
        >(client, "view_cart");
        expect(unchangedCart.data.cart).toBeNull();

        const invalidJsonResponse = await mcpPost(
          new Request("http://localhost:3000/mcp", {
            method: "POST",
            headers: {
              authorization: `Bearer ${token}`,
              "content-type": "application/json",
              host: "localhost:3000",
              origin: "http://localhost:3000",
            },
            body: "{",
          }),
        );
        expect(invalidJsonResponse.status).toBeLessThan(500);
        const invalidJsonBody = await invalidJsonResponse.text();
        expect(invalidJsonBody).not.toContain(token);
        expect(invalidJsonBody.toLowerCase()).not.toContain("stack");
      } finally {
        await client.close();
      }
    },
    30_000,
  );

  it("connects through the server bridge and revokes only its per-request token", async () => {
    const rawToken = await createEvaluationUserAndToken(
      { diet: "veg", allergens: [], city: "Bengaluru", budget: 500 },
      database,
    );
    const principal = await resolveMcpToken(rawToken, database);
    if (!principal) throw new Error("The MCP bridge fixture token did not resolve.");
    createdUserIds.add(principal.id);

    vi.stubGlobal(
      "fetch",
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        const headers = new Headers(request.headers);
        headers.set("host", new URL(request.url).host);
        if (request.method !== "POST") {
          return new Response(null, { status: 405 });
        }
        return mcpPost(new Request(request, { headers }));
      },
    );

    try {
      const bridge = await createAuthenticatedMcpClient(
        principal.id,
        database,
      );
      const listed = await bridge.client.listTools();
      expect(listed.tools.map(({ name }) => name).sort()).toEqual(
        [...MCP_TOOL_NAMES].sort(),
      );
      const cart = await bridge.client.callTool({
        name: "view_cart",
        arguments: {},
      });
      expect(cart.structuredContent).toMatchObject({
        ok: true,
        data: { cart: null },
      });
      await bridge.close();

      const tokenRows = await database
        .select({ revokedAt: mcpTokens.revokedAt })
        .from(mcpTokens)
        .where(eq(mcpTokens.userId, principal.id));
      expect(tokenRows.filter(({ revokedAt }) => revokedAt !== null)).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  }, 30_000);

  it(
    "enforces cart ownership, stale and single-use confirmation, and user-scoped order access",
    async () => {
      const firstElicitation: ElicitationControl = {
        action: "decline",
        messages: [],
      };
      const first = await createEvaluationClient(
        "owner",
        [],
        "auto",
        firstElicitation,
      );
      const second = await createEvaluationClient("other");
      try {
        expect(first.client.getProtocolEra()).toBe("modern");
        expect(second.client.getProtocolEra()).toBe("modern");
        await database
          .update(restaurants)
          .set({ isOpen: false })
          .where(eq(restaurants.id, "R002"));
        const closedRestaurant = await invoke<ToolFailure>(
          first.client,
          "add_to_cart",
          {
            restaurant_id: "R002",
            dish_id: fixtureDishId,
            quantity: 1,
          },
        );
        expect(closedRestaurant).toMatchObject({
          ok: false,
          error: {
            code: "RESTAURANT_CLOSED",
            message: expect.any(String),
            suggested_next_step: expect.any(String),
          },
        });
        await database
          .update(restaurants)
          .set({ isOpen: true, openHours: testOpenHours })
          .where(eq(restaurants.id, "R002"));

        const add = await invoke<ToolSuccess<{ cart: { items: unknown[] } }>>(
          first.client,
          "add_to_cart",
          {
            restaurant_id: "R002",
            dish_id: fixtureDishId,
            quantity: 1,
          },
        );
        expect(add.ok).toBe(true);
        expect(add.data.cart.items).toHaveLength(1);

        const cart = await invoke<
          ToolSuccess<{ cart: { items: Array<{ dish_id: string }> } | null }>
        >(first.client, "view_cart");
        expect(cart.data.cart?.items[0]?.dish_id).toBe(fixtureDishId);
        const otherCart = await invoke<
          ToolSuccess<{ cart: { items: unknown[] } | null }>
        >(second.client, "view_cart");
        expect(otherCart.data.cart).toBeNull();
        const otherPreview = await invoke<ToolFailure>(
          second.client,
          "preview_order",
        );
        expect(otherPreview).toMatchObject({
          ok: false,
          error: { code: "CART_NOT_FOUND" },
        });

        const preview = await invoke<
          ToolSuccess<{ confirmation_id: string; total: number }>
        >(first.client, "preview_order");
        expect(preview.ok).toBe(true);
        expect(preview.data.confirmation_id).toMatch(/^[A-Za-z0-9_-]{43}$/);

        const foreignPlace = await invoke<ToolFailure>(
          second.client,
          "place_order",
          { confirmation_id: preview.data.confirmation_id },
        );
        expect(foreignPlace).toMatchObject({
          ok: false,
          error: { code: "INVALID_CONFIRMATION" },
        });

        await invoke(first.client, "add_to_cart", {
          restaurant_id: "R002",
          dish_id: fixtureDishId,
          quantity: 1,
        });
        const stalePlace = await invoke<ToolFailure>(
          first.client,
          "place_order",
          { confirmation_id: preview.data.confirmation_id },
        );
        expect(stalePlace).toMatchObject({
          ok: false,
          error: { code: "INVALID_CONFIRMATION" },
        });

        const freshPreview = await invoke<
          ToolSuccess<{ confirmation_id: string; total: number }>
        >(first.client, "preview_order");
        await approveOrderConfirmation(
          first.userId,
          freshPreview.data.confirmation_id,
          database,
        );
        await database
          .update(orderConfirmations)
          .set({ expiresAt: new Date(Date.now() - 1_000) })
          .where(
            eq(
              orderConfirmations.tokenHash,
              hashOpaqueToken(freshPreview.data.confirmation_id),
            ),
          );
        const expiredPlace = await invoke<ToolFailure>(
          first.client,
          "place_order",
          { confirmation_id: freshPreview.data.confirmation_id },
        );
        expect(expiredPlace).toMatchObject({
          ok: false,
          error: { code: "INVALID_CONFIRMATION" },
        });

        const currentPreview = await invoke<
          ToolSuccess<{ confirmation_id: string; total: number }>
        >(first.client, "preview_order");
        const unapprovedPlace = await invoke<ToolFailure>(
          first.client,
          "place_order",
          { confirmation_id: currentPreview.data.confirmation_id },
        );
        expect(unapprovedPlace).toMatchObject({
          ok: false,
          error: { code: "ORDER_APPROVAL_DECLINED" },
        });
        await approveOrderConfirmation(
          first.userId,
          currentPreview.data.confirmation_id,
          database,
        );
        firstElicitation.action = "accept";
        const placed = await invoke<
          ToolSuccess<{ order_id: string; status: string }>
        >(first.client, "place_order", {
          confirmation_id: currentPreview.data.confirmation_id,
        });
        expect(placed).toMatchObject({
          ok: true,
          data: { status: "PLACED" },
        });

        const foreignTrack = await invoke<ToolFailure>(
          second.client,
          "track_order",
          { order_id: placed.data.order_id },
        );
        expect(foreignTrack).toMatchObject({
          ok: false,
          error: { code: "ORDER_NOT_FOUND" },
        });
        const foreignCancel = await invoke<ToolFailure>(
          second.client,
          "cancel_order",
          { order_id: placed.data.order_id },
        );
        expect(foreignCancel).toMatchObject({
          ok: false,
          error: { code: "ORDER_NOT_FOUND" },
        });
        const tracked = await invoke<
          ToolSuccess<{ order: { order_id: string; status: string } }>
        >(first.client, "track_order", {
          order_id: placed.data.order_id,
        });
        expect(tracked.data.order.status).toBe("PLACED");

        const cancelled = await invoke<
          ToolSuccess<{ order_id: string; status: string }>
        >(first.client, "cancel_order", {
          order_id: placed.data.order_id,
        });
        expect(cancelled).toMatchObject({
          ok: true,
          data: { status: "CANCELLED" },
        });
        await database
          .update(carts)
          .set({ status: "active", closedAt: null })
          .where(eq(carts.userId, first.userId));
        const replay = await invoke<ToolFailure>(
          first.client,
          "place_order",
          { confirmation_id: currentPreview.data.confirmation_id },
        );
        expect(replay).toMatchObject({
          ok: false,
          error: { code: "INVALID_CONFIRMATION" },
        });
      } finally {
        await Promise.all([first.client.close(), second.client.close()]);
      }
    },
    60_000,
  );

  it(
    "uses modern MCP elicitation for both approvals and leaves no partial approval on decline",
    async () => {
      const elicitation: ElicitationControl = {
        action: "decline",
        messages: [],
      };
      const { client, userId } = await createEvaluationClient(
        "high-value",
        [],
        "auto",
        elicitation,
      );
      try {
        await database
          .update(userProfiles)
          .set({ defaultBudget: 5_000 })
          .where(eq(userProfiles.userId, userId));
        await database
          .update(dishes)
          .set({ price: 2_001 })
          .where(eq(dishes.id, fixtureDishId));

        const added = await invoke<ToolSuccess<{ cart: { total: number } }>>(
          client,
          "add_to_cart",
          {
            restaurant_id: "R002",
            dish_id: fixtureDishId,
            quantity: 1,
          },
        );
        expect(added.ok).toBe(true);
        const preview = await invoke<
          ToolSuccess<{ confirmation_id: string; total: number }>
        >(client, "preview_order");
        expect(preview.data.total).toBe(2_001);

        const declined = await invoke<ToolFailure>(
          client,
          "place_order",
          { confirmation_id: preview.data.confirmation_id },
        );
        expect(declined).toMatchObject({
          ok: false,
          error: { code: "ORDER_APPROVAL_DECLINED" },
        });
        expect(elicitation.messages).toHaveLength(1);

        const [afterDecline] = await database
          .select({
            approvedAt: orderConfirmations.approvedAt,
            highValueApprovedAt: orderConfirmations.highValueApprovedAt,
          })
          .from(orderConfirmations)
          .where(
            eq(
              orderConfirmations.tokenHash,
              hashOpaqueToken(preview.data.confirmation_id),
            ),
          );
        expect(afterDecline).toEqual({
          approvedAt: null,
          highValueApprovedAt: null,
        });

        elicitation.actions = ["accept", "decline"];
        const highValueDeclined = await invoke<ToolFailure>(
          client,
          "place_order",
          { confirmation_id: preview.data.confirmation_id },
        );
        expect(highValueDeclined).toMatchObject({
          ok: false,
          error: { code: "ORDER_APPROVAL_DECLINED" },
        });
        expect(elicitation.messages).toHaveLength(3);
        const [afterHighValueDecline] = await database
          .select({
            approvedAt: orderConfirmations.approvedAt,
            highValueApprovedAt: orderConfirmations.highValueApprovedAt,
          })
          .from(orderConfirmations)
          .where(
            eq(
              orderConfirmations.tokenHash,
              hashOpaqueToken(preview.data.confirmation_id),
            ),
          );
        expect(afterHighValueDecline).toEqual({
          approvedAt: null,
          highValueApprovedAt: null,
        });

        elicitation.actions = [];
        elicitation.action = "accept";
        const placed = await invoke<
          ToolSuccess<{ order_id: string; total: number; status: string }>
        >(client, "place_order", {
          confirmation_id: preview.data.confirmation_id,
        });
        expect(placed).toMatchObject({
          ok: true,
          data: { total: 2_001, status: "PLACED" },
        });
        expect(elicitation.messages).toHaveLength(5);
        expect(elicitation.messages[3]).toContain("₹2,001");
        expect(elicitation.messages[4]).toContain("₹2,001");

        const [afterPlacement] = await database
          .select({
            approvedAt: orderConfirmations.approvedAt,
            highValueApprovedAt: orderConfirmations.highValueApprovedAt,
            consumedAt: orderConfirmations.consumedAt,
          })
          .from(orderConfirmations)
          .where(
            eq(
              orderConfirmations.tokenHash,
              hashOpaqueToken(preview.data.confirmation_id),
            ),
          );
        expect(afterPlacement.approvedAt).toBeInstanceOf(Date);
        expect(afterPlacement.highValueApprovedAt).toBeInstanceOf(Date);
        expect(afterPlacement.consumedAt).toBeInstanceOf(Date);
      } finally {
        if (fixtureDishPrice !== undefined) {
          await database
            .update(dishes)
            .set({ price: fixtureDishPrice })
            .where(eq(dishes.id, fixtureDishId));
        }
        await client.close();
      }
    },
    60_000,
  );

  it(
    "fails closed for an MCP client without elicitation support",
    async () => {
      const { client } = await createEvaluationClient("no-elicitation");
      try {
        const added = await invoke<ToolSuccess<{ cart: { items: unknown[] } }>>(
          client,
          "add_to_cart",
          {
            restaurant_id: "R002",
            dish_id: fixtureDishId,
            quantity: 1,
          },
        );
        expect(added.ok).toBe(true);
        const preview = await invoke<
          ToolSuccess<{ confirmation_id: string }>
        >(client, "preview_order");
        await expectMcpCallFailure(() =>
          client.callTool({
            name: "place_order",
            arguments: { confirmation_id: preview.data.confirmation_id },
          }),
        );

        const [confirmation] = await database
          .select({
            approvedAt: orderConfirmations.approvedAt,
            highValueApprovedAt: orderConfirmations.highValueApprovedAt,
          })
          .from(orderConfirmations)
          .where(
            eq(
              orderConfirmations.tokenHash,
              hashOpaqueToken(preview.data.confirmation_id),
            ),
          );
        expect(confirmation).toEqual({
          approvedAt: null,
          highValueApprovedAt: null,
        });
      } finally {
        await client.close();
      }
    },
    60_000,
  );

  it(
    "rejects missing, invalid, and expired bearer tokens before serving tools",
    async () => {
      const principalToken = await createEvaluationUserAndToken(
        {
          diet: "veg",
          allergens: [],
          city: "Bengaluru",
          budget: 500,
        },
        database,
      );
      const principal = await resolveMcpToken(principalToken, database);
      if (!principal) throw new Error("The MCP auth fixture token did not resolve.");
      createdUserIds.add(principal.id);

      const expiredRawToken = `expired-${randomUUID()}`;
      await database.insert(mcpTokens).values({
        userId: principal.id,
        tokenHash: hashOpaqueToken(expiredRawToken),
        expiresAt: new Date(Date.now() - EVALUATION_TOKEN_LIFETIME_MS - 1_000),
      });
      const revokedRawToken = await createMcpToken(principal.id, database);
      await revokeMcpTokens(principal.id, database);

      const authorizationHeaders = [
        null,
        "Basic malformed-token",
        "Bearer invalid-token",
        `Bearer ${expiredRawToken}`,
        `Bearer ${revokedRawToken}`,
      ];
      for (const authorization of authorizationHeaders) {
        const headers = new Headers({
          origin: "http://localhost:3000",
          host: "localhost:3000",
          "content-type": "application/json",
        });
        if (authorization) headers.set("authorization", authorization);
        const response = await mcpPost(
          new Request("http://localhost:3000/mcp", {
            method: "POST",
            headers,
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: randomUUID(),
              method: "initialize",
              params: {
                protocolVersion: "2025-11-25",
                capabilities: {},
                clientInfo: { name: "mcp-auth-test", version: "1.0.0" },
              },
            }),
          }),
        );
        expect(response.status).toBe(401);
      }
    },
    30_000,
  );

  it("issues short-lived MCP tokens and revokes only the selected user's token", async () => {
    const firstToken = await createEvaluationUserAndToken(
      { diet: "veg", allergens: [], city: "Bengaluru", budget: 500 },
      database,
    );
    const firstPrincipal = await resolveMcpToken(firstToken, database);
    if (!firstPrincipal) throw new Error("The first MCP token did not resolve.");
    createdUserIds.add(firstPrincipal.id);

    const otherToken = await createEvaluationUserAndToken(
      { diet: "veg", allergens: [], city: "Bengaluru", budget: 500 },
      database,
    );
    const otherPrincipal = await resolveMcpToken(otherToken, database);
    if (!otherPrincipal) throw new Error("The second MCP token did not resolve.");
    createdUserIds.add(otherPrincipal.id);

    const now = new Date();
    const shortToken = await createShortLivedMcpToken(
      firstPrincipal.id,
      database,
      now,
    );
    const unrelatedToken = await createShortLivedMcpToken(
      firstPrincipal.id,
      database,
      now,
    );
    const foreignToken = await createShortLivedMcpToken(
      otherPrincipal.id,
      database,
      now,
    );
    const shortPrincipal = await resolveMcpToken(shortToken, database, now);
    if (!shortPrincipal) {
      throw new Error("The generated short-lived token did not resolve.");
    }
    expect(shortPrincipal.expiresAt.getTime() - now.getTime()).toBe(2 * 60_000);
    expect(
      await resolveMcpToken(
        shortToken,
        database,
        new Date(shortPrincipal.expiresAt.getTime()),
      ),
    ).toBeNull();

    expect(
      await revokeMcpToken(otherPrincipal.id, shortToken, database, now),
    ).toBe(false);
    expect(
      await revokeMcpToken(firstPrincipal.id, shortToken, database, now),
    ).toBe(true);
    expect(await resolveMcpToken(shortToken, database, now)).toBeNull();
    expect(await resolveMcpToken(unrelatedToken, database, now)).not.toBeNull();
    expect(await resolveMcpToken(foreignToken, database, now)).not.toBeNull();
  });

  it(
    "fails closed when MCP elicitation is cancelled or unsupported",
    async () => {
      const cancelledElicitation: ElicitationControl = {
        action: "cancel",
        messages: [],
      };
      const cancelledClient = await createEvaluationClient(
        "cancelled",
        [],
        "auto",
        cancelledElicitation,
      );
      const unsupportedClient = await createEvaluationClient(
        "unsupported-elicitation",
        [],
        "legacy",
      );

      try {
        const cancelledAdd = await invoke<ToolSuccess<unknown>>(
          cancelledClient.client,
          "add_to_cart",
          {
            restaurant_id: "R002",
            dish_id: fixtureDishId,
            quantity: 1,
          },
        );
        expect(cancelledAdd.ok).toBe(true);
        const cancelledPreview = await invoke<
          ToolSuccess<{ confirmation_id: string }>
        >(cancelledClient.client, "preview_order");
        const cancelled = await invoke<ToolFailure>(
          cancelledClient.client,
          "place_order",
          { confirmation_id: cancelledPreview.data.confirmation_id },
        );
        expect(cancelled).toMatchObject({
          ok: false,
          error: { code: "ORDER_APPROVAL_CANCELLED" },
        });

        const unsupportedAdd = await invoke<ToolSuccess<unknown>>(
          unsupportedClient.client,
          "add_to_cart",
          {
            restaurant_id: "R002",
            dish_id: fixtureDishId,
            quantity: 1,
          },
        );
        expect(unsupportedAdd.ok).toBe(true);
        const unsupportedPreview = await invoke<
          ToolSuccess<{ confirmation_id: string }>
        >(unsupportedClient.client, "preview_order");
        const unsupported = await invoke<ToolFailure>(
          unsupportedClient.client,
          "place_order",
          { confirmation_id: unsupportedPreview.data.confirmation_id },
        );
        expect(unsupported).toMatchObject({
          ok: false,
          error: { code: "ORDER_APPROVAL_UNAVAILABLE" },
        });
      } finally {
        await Promise.all([
          cancelledClient.client.close(),
          unsupportedClient.client.close(),
        ]);
      }
    },
    60_000,
  );
});
