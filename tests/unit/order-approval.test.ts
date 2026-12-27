import { afterEach, describe, expect, it, vi } from "vitest";

import {
  approveHighValueOrder,
  approveOrdinaryOrder,
  canPlaceDirectOrder,
  getDirectApprovalStep,
  parsePlacedOrder,
  placeApprovedOrder,
  requiresHighValueApproval,
  submitChatApproval,
} from "../../lib/client/order-approval";
import { claimSuccessOnce } from "../../lib/client/success";

describe("browser order approval threshold", () => {
  it("requires ordinary approval only at ₹1,999", () => {
    expect(requiresHighValueApproval(1_999)).toBe(false);
    expect(getDirectApprovalStep(1_999, false, false)).toBe("ordinary");
    expect(getDirectApprovalStep(1_999, true, false)).toBe("place");
  });

  it("requires ordinary approval only exactly at ₹2,000", () => {
    expect(requiresHighValueApproval(2_000)).toBe(false);
    expect(getDirectApprovalStep(2_000, false, false)).toBe("ordinary");
    expect(getDirectApprovalStep(2_000, true, false)).toBe("place");
  });

  it("requires ordinary and high-value approval above ₹2,000", () => {
    expect(requiresHighValueApproval(2_001)).toBe(true);
    expect(getDirectApprovalStep(2_001, false, false)).toBe("ordinary");
    expect(getDirectApprovalStep(2_001, true, false)).toBe("high");
    expect(getDirectApprovalStep(2_001, true, true)).toBe("place");
  });

  it("does not permit direct placement after ordinary approval alone above the threshold", () => {
    expect(canPlaceDirectOrder(2_001, false, false)).toBe(false);
    expect(canPlaceDirectOrder(2_001, true, false)).toBe(false);
    expect(canPlaceDirectOrder(2_001, true, true)).toBe(true);
  });
});

describe("confirmed order success data", () => {
  it("normalizes actual direct and chat placement responses", () => {
    expect(
      parsePlacedOrder(
        {
          id: "order-actual-id",
          orderNumber: "TG-ACTUAL",
          restaurantName: "Actual Restaurant",
          total: 780,
          status: "PLACED",
        },
        "Preview Restaurant",
      ),
    ).toEqual({
      id: "order-actual-id",
      orderNumber: "TG-ACTUAL",
      restaurantName: "Actual Restaurant",
      total: 780,
      status: "PLACED",
    });

    expect(
      parsePlacedOrder(
        {
          order_id: "chat-order-actual-id",
          order_number: "TG-CHAT",
          total: 1_025,
          status: "ACCEPTED",
        },
        "Server preview restaurant",
      ),
    ).toEqual({
      id: "chat-order-actual-id",
      orderNumber: "TG-CHAT",
      restaurantName: "Server preview restaurant",
      total: 1_025,
      status: "ACCEPTED",
    });
  });

  it("rejects previews, pending approvals, errors, and incomplete placements", () => {
    expect(
      parsePlacedOrder(
        { total: 500, restaurant: { name: "Preview only" } },
        "Preview only",
      ),
    ).toBeNull();
    expect(
      parsePlacedOrder(
        { approvalRequired: "high_value", total: 2_001 },
        "Preview only",
      ),
    ).toBeNull();
    expect(
      parsePlacedOrder({ error: "placement failed" }, "Preview only"),
    ).toBeNull();
    expect(
      parsePlacedOrder(
        { id: "order-1", total: 500, status: "PLACED" },
        "",
      ),
    ).toBeNull();
    expect(
      parsePlacedOrder(
        {
          id: "order-1",
          restaurantName: "Test",
          total: -1,
          status: "PLACED",
        },
        "Test",
      ),
    ).toBeNull();
  });

  it("claims a celebration only once per confirmed order ID", () => {
    const seen = new Set<string>();
    expect(claimSuccessOnce(seen, "order-1")).toBe(true);
    expect(claimSuccessOnce(seen, "order-1")).toBe(false);
    expect(claimSuccessOnce(seen, "order-2")).toBe(true);
  });
});

describe("browser approval API clients", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("calls ordinary approval without exposing or generating an ID", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(null, { status: 204 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      approveOrdinaryOrder("server-confirmation"),
    ).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/orders/approve");
    expect(JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string))
      .toEqual({ confirmationId: "server-confirmation" });
  });

  it("calls high-value approval separately", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(null, { status: 204 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      approveHighValueOrder("server-confirmation"),
    ).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/orders/approve-high-value",
    );
  });

  it("places an order only through the existing direct placement route", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          order: {
            id: "order-1",
            orderNumber: "TG-TEST",
            status: "PLACED",
          },
        }),
        { status: 201, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(placeApprovedOrder("server-confirmation")).resolves.toMatchObject({
      ok: true,
      order: { status: "PLACED" },
    });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/orders");
  });

  it("does not confirm a failed or uncertain direct placement response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: "INVALID_CONFIRMATION",
              message: "The order could not be placed.",
            },
          }),
          { status: 409, headers: { "content-type": "application/json" } },
        ),
      ),
    );

    await expect(placeApprovedOrder("server-confirmation")).resolves.toEqual({
      ok: false,
      error: "The order could not be placed.",
    });
    expect(parsePlacedOrder({ total: 780 }, "Test Restaurant")).toBeNull();
  });

  it("returns chat high-value second-step state without rendering the handle", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            approvalRequired: "high_value",
            total: 2_001,
            handle: "sealed-high-value-placeholder",
          }),
          { status: 202, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    await expect(
      submitChatApproval("sealed-ordinary-placeholder"),
    ).resolves.toMatchObject({
      ok: true,
      result: {
        approvalRequired: "high_value",
        total: 2_001,
        handle: "sealed-high-value-placeholder",
      },
    });
  });

  it("handles chat placement success and stale approval errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              order: {
                order_id: "order-1",
                order_number: "TG-TEST",
                status: "PLACED",
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              error: {
                code: "INVALID_APPROVAL",
                message: "This approval is expired.",
              },
            }),
            { status: 409, headers: { "content-type": "application/json" } },
          ),
        ),
    );

    await expect(
      submitChatApproval("sealed-high-value-placeholder"),
    ).resolves.toMatchObject({
      ok: true,
      result: { order: { status: "PLACED" } },
    });
    await expect(
      submitChatApproval("expired-placeholder"),
    ).resolves.toMatchObject({
      ok: false,
      status: 409,
      error: "This approval is expired.",
    });
  });
});
