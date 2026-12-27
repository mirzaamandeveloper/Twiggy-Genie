import { readApiError } from "./http";

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface OrderSummary {
  id: string;
  orderNumber: string;
  userId: string;
  cartId: string | null;
  restaurantId: string | null;
  restaurantName: string;
  status: OrderStatus;
  subtotal: number;
  total: number;
  deliveryContactName: string;
  deliveryAddress: string;
  deliveryCity: string;
  deliveryLatitude: number | null;
  deliveryLongitude: number | null;
  estimatedDeliveryMinutes: number | null;
  placedAt: string;
  statusChangedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderItem {
  id: string;
  orderId: string;
  dishId: string | null;
  dishName: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  createdAt: string;
}

export interface OrderStatusEvent {
  id: string;
  orderId: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  createdAt: string;
}

export interface OrderDetailResponse {
  order: OrderSummary;
  items: OrderItem[];
  statusHistory: OrderStatusEvent[];
  estimatedDeliveryAt: string | null;
}

export interface OrderHistoryResponse {
  orders: OrderSummary[];
  total: number;
  page: number;
  limit: number;
}

export interface OrderGroups {
  active: OrderSummary[];
  completed: OrderSummary[];
  cancelled: OrderSummary[];
}

export function groupOrdersByStatus(
  orders: readonly OrderSummary[],
): OrderGroups {
  const groups: OrderGroups = {
    active: [],
    completed: [],
    cancelled: [],
  };

  for (const order of orders) {
    if (order.status === "DELIVERED") {
      groups.completed.push(order);
    } else if (order.status === "CANCELLED") {
      groups.cancelled.push(order);
    } else {
      groups.active.push(order);
    }
  }

  return groups;
}

export function isConfirmedCancellation(
  order: OrderSummary,
  expectedOrderId: string,
): boolean {
  return (
    order.id === expectedOrderId &&
    order.status === "CANCELLED" &&
    typeof order.restaurantName === "string" &&
    order.restaurantName.trim().length > 0
  );
}

export function isCancellableStatus(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED";
}

export function statusLabel(status: OrderStatus): string {
  const labels: Record<OrderStatus, string> = {
    PLACED: "Placed",
    ACCEPTED: "Accepted",
    PREPARING: "Preparing",
    OUT_FOR_DELIVERY: "Out for delivery",
    DELIVERED: "Delivered",
    CANCELLED: "Cancelled",
  };
  return labels[status];
}

export async function fetchOrders(
  page = 1,
  limit = 20,
): Promise<
  | { ok: true; data: OrderHistoryResponse }
  | { ok: false; status: number; error: string }
> {
  try {
    const response = await fetch(
      `/api/orders?page=${page}&limit=${limit}`,
      { credentials: "same-origin", cache: "no-store" },
    );
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: await readApiError(response),
      };
    }
    return {
      ok: true,
      data: (await response.json()) as OrderHistoryResponse,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      error: "The network request failed. Please check your connection.",
    };
  }
}

export async function fetchOrder(
  orderId: string,
): Promise<
  | { ok: true; data: OrderDetailResponse }
  | { ok: false; status: number; error: string }
> {
  try {
    const response = await fetch(
      `/api/orders/${encodeURIComponent(orderId)}`,
      { credentials: "same-origin", cache: "no-store" },
    );
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: await readApiError(response),
      };
    }
    return {
      ok: true,
      data: (await response.json()) as OrderDetailResponse,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      error: "The network request failed. Please check your connection.",
    };
  }
}

export async function cancelOrder(
  orderId: string,
): Promise<
  | { ok: true; order: OrderSummary }
  | { ok: false; status: number; error: string }
> {
  try {
    const response = await fetch(
      `/api/orders/${encodeURIComponent(orderId)}/cancel`,
      {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: "{}",
      },
    );
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: await readApiError(response),
      };
    }
    const payload = (await response.json()) as { order: OrderSummary };
    return { ok: true, order: payload.order };
  } catch {
    return {
      ok: false,
      status: 0,
      error: "The network request failed. Please check your connection.",
    };
  }
}
