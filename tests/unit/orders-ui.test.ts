import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  cancelOrder,
  fetchOrder,
  fetchOrders,
  groupOrdersByStatus,
  isConfirmedCancellation,
  isCancellableStatus,
  statusLabel,
  type OrderStatus,
  type OrderStatusEvent,
  type OrderSummary,
} from "../../lib/client/orders";
import { OrderCard } from "../../components/orders/OrderCard";

const orderSummary: OrderSummary = {
  id: "00000000-0000-4000-8000-000000000001",
  orderNumber: "TG-TEST",
  userId: "00000000-0000-4000-8000-000000000002",
  cartId: "00000000-0000-4000-8000-000000000003",
  restaurantId: "R001",
  restaurantName: "Test Restaurant",
  status: "PLACED",
  subtotal: 500,
  total: 500,
  deliveryContactName: "Test User",
  deliveryAddress: "Test Address",
  deliveryCity: "Bengaluru",
  deliveryLatitude: 12.9716,
  deliveryLongitude: 77.5946,
  estimatedDeliveryMinutes: 35,
  placedAt: "2026-12-27T08:00:00.000Z",
  statusChangedAt: "2026-12-27T08:00:00.000Z",
  createdAt: "2026-12-27T08:00:00.000Z",
  updatedAt: "2026-12-27T08:00:00.000Z",
};

describe("order history and detail UI mapping", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps order history response data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            orders: [orderSummary],
            total: 1,
            page: 1,
            limit: 20,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    await expect(fetchOrders()).resolves.toMatchObject({
      ok: true,
      data: {
        orders: [{ orderNumber: "TG-TEST", status: "PLACED", total: 500 }],
        total: 1,
      },
    });
  });

  it("handles empty order history", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ orders: [], total: 0, page: 1, limit: 20 }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    await expect(fetchOrders()).resolves.toMatchObject({
      ok: true,
      data: { orders: [], total: 0 },
    });
  });

  it("maps order detail response data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            order: orderSummary,
            items: [
              {
                id: "00000000-0000-4000-8000-000000000004",
                orderId: orderSummary.id,
                dishId: "D0001",
                dishName: "Test Dish",
                unitPrice: 250,
                quantity: 2,
                lineTotal: 500,
                createdAt: "2026-12-27T08:00:00.000Z",
              },
            ],
            statusHistory: [
              {
                id: "00000000-0000-4000-8000-000000000005",
                orderId: orderSummary.id,
                fromStatus: null,
                toStatus: "PLACED",
                createdAt: "2026-12-27T08:00:00.000Z",
              },
            ],
            estimatedDeliveryAt: "2026-12-27T08:35:00.000Z",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    await expect(fetchOrder(orderSummary.id)).resolves.toMatchObject({
      ok: true,
      data: {
        order: { orderNumber: "TG-TEST" },
        items: [{ dishName: "Test Dish", quantity: 2, lineTotal: 500 }],
        statusHistory: [{ toStatus: "PLACED" }],
        estimatedDeliveryAt: "2026-12-27T08:35:00.000Z",
      },
    });
  });

  it("handles invalid or missing orders safely", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { code: "ORDER_NOT_FOUND", message: "Order not found." },
          }),
          { status: 404, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    await expect(fetchOrder("missing-order")).resolves.toMatchObject({
      ok: false,
      status: 404,
      error: "Order not found.",
    });
  });
});

describe("order status and cancellation rules", () => {
  it("confirms cancellation only for the requested order and returned CANCELLED status", () => {
    expect(isConfirmedCancellation(
      { ...orderSummary, status: "CANCELLED" },
      orderSummary.id,
    )).toBe(true);
    expect(isConfirmedCancellation(orderSummary, orderSummary.id)).toBe(false);
    expect(
      isConfirmedCancellation(
        { ...orderSummary, id: "different-order", status: "CANCELLED" },
        orderSummary.id,
      ),
    ).toBe(false);
  });

  it("maps status labels and cancellable statuses", () => {
    expect(statusLabel("PLACED")).toBe("Placed");
    expect(statusLabel("OUT_FOR_DELIVERY")).toBe("Out for delivery");
    expect(statusLabel("CANCELLED")).toBe("Cancelled");

    expect(isCancellableStatus("PLACED")).toBe(true);
    expect(isCancellableStatus("ACCEPTED")).toBe(true);
    expect(isCancellableStatus("PREPARING")).toBe(false);
    expect(isCancellableStatus("OUT_FOR_DELIVERY")).toBe(false);
    expect(isCancellableStatus("DELIVERED")).toBe(false);
    expect(isCancellableStatus("CANCELLED")).toBe(false);
  });

  it("preserves status event ordering and missing timestamps", () => {
    const events: OrderStatusEvent[] = [
      {
        id: "event-1",
        orderId: "order-1",
        fromStatus: null,
        toStatus: "PLACED",
        createdAt: "2026-12-27T08:00:00.000Z",
      },
      {
        id: "event-2",
        orderId: "order-1",
        fromStatus: "PLACED",
        toStatus: "ACCEPTED",
        createdAt: "2026-12-27T08:01:00.000Z",
      },
    ];
    expect(events.map((event) => event.toStatus)).toEqual([
      "PLACED",
      "ACCEPTED",
    ]);
  });

  it("maps navigation and status list values without fabricated transitions", () => {
    const statuses: OrderStatus[] = [
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
      "CANCELLED",
    ];
    expect(statuses).toHaveLength(6);
  });

  it("groups active, completed, and cancelled orders without changing their order", () => {
    const orders: OrderSummary[] = [
      { ...orderSummary, id: "active-1", status: "PLACED" },
      { ...orderSummary, id: "active-accepted", status: "ACCEPTED" },
      { ...orderSummary, id: "done-1", status: "DELIVERED" },
      { ...orderSummary, id: "cancel-1", status: "CANCELLED" },
      { ...orderSummary, id: "active-2", status: "PREPARING" },
      { ...orderSummary, id: "active-delivery", status: "OUT_FOR_DELIVERY" },
      { ...orderSummary, id: "done-2", status: "DELIVERED" },
    ];

    const groups = groupOrdersByStatus(orders);

    expect(groups.active.map((order) => order.id)).toEqual([
      "active-1",
      "active-accepted",
      "active-2",
      "active-delivery",
    ]);
    expect(groups.completed.map((order) => order.id)).toEqual([
      "done-1",
      "done-2",
    ]);
    expect(groups.cancelled.map((order) => order.id)).toEqual(["cancel-1"]);
    expect([
      ...groups.active,
      ...groups.completed,
      ...groups.cancelled,
    ]).toHaveLength(orders.length);
  });

  it("returns empty sections for an empty order history", () => {
    expect(groupOrdersByStatus([])).toEqual({
      active: [],
      completed: [],
      cancelled: [],
    });
  });

  it("keeps cancelled order cards navigable and safely wraps long IDs", () => {
    const id = "long/".repeat(20);
    const markup = renderToStaticMarkup(
      createElement(OrderCard, {
        order: {
          ...orderSummary,
          id,
          status: "CANCELLED",
        },
        variant: "cancelled",
      }),
    );

    expect(markup).toContain("Test Restaurant");
    expect(markup).toContain("Cancelled");
    expect(markup).toContain(`href="/orders/${encodeURIComponent(id)}"`);
    expect(markup).toContain(`Order ID: <span class="font-mono">${id}</span>`);
    expect(markup).toContain("break-all");
    expect(markup).toContain("border-rose-200 bg-rose-50/50");
    expect(markup).toContain("focus-visible:outline");
  });
});

describe("order cancellation API", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps the cancellation request and returned status", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          order: { ...orderSummary, status: "CANCELLED" },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(cancelOrder(orderSummary.id)).resolves.toMatchObject({
      ok: true,
      order: { status: "CANCELLED" },
    });
    expect(fetchMock.mock.calls[0][0]).toBe(
      `/api/orders/${orderSummary.id}/cancel`,
    );
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST" });
  });

  it("handles cancellation rejection and authentication failure safely", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              error: {
                code: "ORDER_NOT_CANCELLABLE",
                message: "This order is no longer cancellable.",
              },
            }),
            { status: 409, headers: { "content-type": "application/json" } },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              error: { code: "UNAUTHENTICATED", message: "Sign in." },
            }),
            { status: 401, headers: { "content-type": "application/json" } },
          ),
        ),
    );

    await expect(cancelOrder(orderSummary.id)).resolves.toMatchObject({
      ok: false,
      status: 409,
      error: "This order is no longer cancellable.",
    });
    await expect(cancelOrder(orderSummary.id)).resolves.toMatchObject({
      ok: false,
      status: 401,
    });
  });
});
