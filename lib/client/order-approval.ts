import { readApiError } from "./http";
import type { OrderStatus } from "./orders";

export interface PlacedOrderConfirmation {
  id: string;
  orderNumber?: string;
  restaurantName: string;
  total: number;
  status: OrderStatus;
}

const orderStatuses = new Set<OrderStatus>([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);

function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && orderStatuses.has(value as OrderStatus);
}

export function parsePlacedOrder(
  value: unknown,
  fallbackRestaurantName: string,
): PlacedOrderConfirmation | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const order = value as Record<string, unknown>;
  const id =
    typeof order.id === "string" ? order.id : order.order_id;
  const orderNumber =
    typeof order.orderNumber === "string"
      ? order.orderNumber
      : order.order_number;
  const restaurantName =
    typeof order.restaurantName === "string"
      ? order.restaurantName
      : typeof order.restaurant_name === "string"
        ? order.restaurant_name
        : fallbackRestaurantName;

  if (
    typeof id !== "string" ||
    !id.trim() ||
    !restaurantName.trim() ||
    !Number.isInteger(order.total) ||
    typeof order.total !== "number" ||
    order.total < 0 ||
    !isOrderStatus(order.status)
  ) {
    return null;
  }

  return {
    id,
    ...(typeof orderNumber === "string" ? { orderNumber } : {}),
    restaurantName,
    total: order.total,
    status: order.status,
  };
}

export interface DirectOrderPreview {
  restaurant: { id: string; name: string };
  items: Array<{
    dishId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  subtotal: number;
  charges: Array<{ label: string; amount: number }>;
  total: number;
  estimatedDelivery: {
    available: boolean;
    approximate: boolean;
    minutes: number | null;
    distanceKm: number | null;
  };
  confirmationId: string;
  expiresAt: string;
}

export function requiresHighValueApproval(total: number): boolean {
  return Number.isFinite(total) && total > 2_000;
}

export function getDirectApprovalStep(
  total: number,
  ordinaryApproved: boolean,
  highValueApproved: boolean,
): "ordinary" | "high" | "place" | "complete" {
  if (!ordinaryApproved) return "ordinary";
  if (requiresHighValueApproval(total) && !highValueApproved) {
    return "high";
  }
  return "place";
}

export function canPlaceDirectOrder(
  total: number,
  ordinaryApproved: boolean,
  highValueApproved: boolean,
): boolean {
  return getDirectApprovalStep(
    total,
    ordinaryApproved,
    highValueApproved,
  ) === "place";
}

export async function approveOrdinaryOrder(
  confirmationId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const response = await fetch("/api/orders/approve", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirmationId }),
    });
    if (!response.ok) {
      return { ok: false, error: await readApiError(response) };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "The network request failed. Please try again.",
    };
  }
}

export async function approveHighValueOrder(
  confirmationId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const response = await fetch("/api/orders/approve-high-value", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirmationId }),
    });
    if (!response.ok) {
      return { ok: false, error: await readApiError(response) };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "The network request failed. Please try again.",
    };
  }
}

export async function placeApprovedOrder(
  confirmationId: string,
): Promise<
  | { ok: true; order: Record<string, unknown> }
  | { ok: false; error: string }
> {
  try {
    const response = await fetch("/api/orders", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirmationId }),
    });
    if (!response.ok) {
      return { ok: false, error: await readApiError(response) };
    }
    const payload = (await response.json()) as {
      order: Record<string, unknown>;
    };
    return { ok: true, order: payload.order };
  } catch {
    return {
      ok: false,
      error: "The network request failed. Please try again.",
    };
  }
}

export interface ChatApprovalResult {
  approvalRequired?: "high_value";
  total?: number;
  handle?: string;
  order?: Record<string, unknown>;
}

export async function submitChatApproval(
  handle: string,
): Promise<
  | { ok: true; result: ChatApprovalResult }
  | { ok: false; status: number; error: string }
> {
  try {
    const response = await fetch("/api/chat/approve-order", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ handle }),
    });
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: await readApiError(response),
      };
    }
    return {
      ok: true,
      result: (await response.json()) as ChatApprovalResult,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      error: "The network request failed. Please try again.",
    };
  }
}
