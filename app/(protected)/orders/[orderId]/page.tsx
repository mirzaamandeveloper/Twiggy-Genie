"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AppShell } from "../../../../components/app/AppShell";
import { CancelOrderDialog } from "../../../../components/orders/CancelOrderDialog";
import { OrderStatusBadge } from "../../../../components/orders/OrderStatusBadge";
import { OrderStatusTimeline } from "../../../../components/orders/OrderStatusTimeline";
import { OrderCancellationConfirmation } from "../../../../components/success/OrderCancellationConfirmation";
import { claimSuccessOnce } from "../../../../lib/client/success";
import {
  cancelOrder,
  fetchOrder,
  isConfirmedCancellation,
  isCancellableStatus,
  type OrderDetailResponse,
  type OrderSummary,
} from "../../../../lib/client/orders";

export default function OrderDetailPage() {
  const params = useParams<{ orderId: string }>();
  const orderId = params.orderId;
  const [data, setData] = useState<OrderDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelledOrder, setCancelledOrder] = useState<{
    requestedOrderId: string;
    order: OrderSummary;
  } | null>(null);
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cancellationInFlightRef = useRef(false);
  const celebratedCancellationIdsRef = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    cancellationInFlightRef.current = false;
    void fetchOrder(orderId).then((result) => {
      if (!active) return;
      setLoading(false);
      if (result.ok) {
        setData(result.data);
        if (
          result.data.order.status === "DELIVERED" ||
          result.data.order.status === "CANCELLED"
        ) {
          if (pollingRef.current) clearInterval(pollingRef.current);
        }
      } else {
        setError(result.error);
      }
    });
    return () => {
      active = false;
    };
  }, [orderId]);

  useEffect(() => {
    if (!data) return;
    if (
      data.order.status === "DELIVERED" ||
      data.order.status === "CANCELLED"
    ) {
      return;
    }
    let active = true;
    pollingRef.current = setInterval(() => {
      void fetchOrder(orderId).then((result) => {
        if (!active) return;
        if (result.ok) {
          setData(result.data);
        } else {
          setError(result.error);
        }
      });
    }, 30_000);
    return () => {
      active = false;
      if (pollingRef.current) clearInterval(pollingRef.current);
    };
  }, [data, orderId]);

  async function confirmCancellation() {
    if (cancelling || cancellationInFlightRef.current || !data) return;
    cancellationInFlightRef.current = true;
    setCancelling(true);
    setError("");
    const result = await cancelOrder(orderId);
    setCancelling(false);
    if (!result.ok) {
      cancellationInFlightRef.current = false;
      setError(result.error);
      setCancelOpen(false);
      return;
    }
    if (!isConfirmedCancellation(result.order, data.order.id)) {
      cancellationInFlightRef.current = false;
      setError("The cancellation response could not be confirmed. Refresh the order.");
      setCancelOpen(false);
      return;
    }
    setData((current) =>
      current
        ? {
            ...current,
            order: result.order,
            statusHistory: [
              ...current.statusHistory,
              {
                id: `cancelled-${result.order.statusChangedAt}`,
                orderId: result.order.id,
                fromStatus: current.order.status,
                toStatus: "CANCELLED",
                createdAt: result.order.statusChangedAt,
              },
            ],
          }
        : current,
    );
    setCancelOpen(false);
    if (claimSuccessOnce(celebratedCancellationIdsRef.current, result.order.id)) {
      setCancelledOrder({ requestedOrderId: orderId, order: result.order });
    }
  }

  return (
    <AppShell title="Order details">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <Link
          href="/orders"
          className="inline-flex min-h-11 items-center rounded-full border border-stone-300 bg-white px-4 text-sm font-bold text-stone-700"
        >
          Back to orders
        </Link>

        {error && (
          <div
            role="alert"
            className="mt-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {error}
          </div>
        )}
        {cancelledOrder?.requestedOrderId === orderId && (
          <div className="mt-5">
            <OrderCancellationConfirmation order={cancelledOrder.order} />
          </div>
        )}

        {loading ? (
          <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_340px]">
            <div className="h-96 animate-pulse rounded-[1.75rem] bg-stone-200" />
            <div className="h-72 animate-pulse rounded-[1.75rem] bg-stone-200" />
          </div>
        ) : !data ? (
          <div className="mt-6 rounded-[2rem] border border-dashed border-stone-300 bg-white px-6 py-16 text-center">
            <p className="text-xl font-black text-[#17211b]">
              Order unavailable
            </p>
            <p className="mt-2 text-sm text-stone-500">
              Check the order link or return to order history.
            </p>
          </div>
        ) : (
          <>
            <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
              <section className="space-y-6">
                <article className="rounded-[1.75rem] border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.14em] text-stone-400">
                        {data.order.orderNumber}
                      </p>
                      <h1 className="mt-2 text-2xl font-black text-[#17211b]">
                        {data.order.restaurantName}
                      </h1>
                    </div>
                    <OrderStatusBadge status={data.order.status} />
                  </div>
                  <p className="mt-4 text-sm text-stone-500">
                    Placed {new Date(data.order.placedAt).toLocaleString()}
                  </p>

                  <div className="mt-6 space-y-3">
                    {data.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-start justify-between gap-4 border-b border-stone-100 pb-3"
                      >
                        <div>
                          <p className="text-sm font-bold text-stone-800">
                            {item.quantity} × {item.dishName}
                          </p>
                          <p className="mt-1 text-xs text-stone-400">
                            ₹{item.unitPrice} each
                          </p>
                        </div>
                        <p className="shrink-0 text-sm font-black text-emerald-800">
                          ₹{item.lineTotal}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="mt-6 space-y-3 text-sm">
                    <div className="flex justify-between gap-4">
                      <span className="text-stone-500">Subtotal</span>
                      <span className="font-bold">₹{data.order.subtotal}</span>
                    </div>
                    <div className="flex justify-between gap-4 border-t border-stone-200 pt-3 text-base">
                      <span className="font-black">Total</span>
                      <span className="font-black text-emerald-800">
                        ₹{data.order.total}
                      </span>
                    </div>
                  </div>
                </article>

                <article className="rounded-[1.75rem] border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
                  <h2 className="font-black text-[#17211b]">Status timeline</h2>
                  <div className="mt-5">
                    <OrderStatusTimeline
                      status={data.order.status}
                      statusHistory={data.statusHistory}
                    />
                  </div>
                </article>
              </section>

              <aside className="h-fit space-y-4 lg:sticky lg:top-24">
                <article className="rounded-[1.75rem] border border-stone-200 bg-white p-5 shadow-sm">
                  <h2 className="font-black text-[#17211b]">Delivery</h2>
                  <p className="mt-3 text-sm font-bold text-stone-700">
                    {data.order.deliveryContactName}
                  </p>
                  <p className="mt-1 text-sm leading-6 text-stone-500">
                    {data.order.deliveryAddress}
                    {data.order.deliveryCity
                      ? `, ${data.order.deliveryCity}`
                      : ""}
                  </p>
                  {data.estimatedDeliveryAt && (
                    <p className="mt-4 text-xs font-bold text-emerald-800">
                      Estimated by{" "}
                      {new Date(data.estimatedDeliveryAt).toLocaleString()}
                    </p>
                  )}
                </article>

                {isCancellableStatus(data.order.status) && (
                  <button
                    type="button"
                    onClick={() => setCancelOpen(true)}
                    disabled={cancelling}
                    className="min-h-12 w-full rounded-2xl border border-red-200 bg-white px-4 text-sm font-bold text-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Cancel order
                  </button>
                )}
              </aside>
            </div>
          </>
        )}
      </div>

      {data && (
        <CancelOrderDialog
          open={cancelOpen}
          orderNumber={data.order.orderNumber}
          busy={cancelling}
          onConfirm={() => void confirmCancellation()}
          onClose={() => setCancelOpen(false)}
        />
      )}
    </AppShell>
  );
}
