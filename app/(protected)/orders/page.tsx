"use client";

import { useEffect, useState } from "react";
import { AppShell } from "../../../components/app/AppShell";
import { OrderCard } from "../../../components/orders/OrderCard";
import {
  fetchOrders,
  groupOrdersByStatus,
  type OrderGroups,
  type OrderHistoryResponse,
} from "../../../lib/client/orders";

export default function OrdersPage() {
  const [data, setData] = useState<OrderHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const limit = 20;

  async function loadOrders(nextPage = page) {
    setLoading(true);
    setError("");
    const result = await fetchOrders(nextPage, limit);
    setLoading(false);
    if (result.ok) {
      setData(result.data);
      setPage(result.data.page);
    } else {
      setError(result.error);
    }
  }

  useEffect(() => {
    let active = true;
    void fetchOrders(1, limit).then((result) => {
      if (!active) return;
      setLoading(false);
      if (result.ok) {
        setData(result.data);
        setPage(result.data.page);
      } else {
        setError(result.error);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const totalPages =
    data && data.limit > 0
      ? Math.max(1, Math.ceil(data.total / data.limit))
      : 1;
  const orderGroups = groupOrdersByStatus(data?.orders ?? []);
  const orderSections: {
    key: keyof OrderGroups;
    title: string;
    description: string;
    className: string;
  }[] = [
    {
      key: "active",
      title: "Active orders",
      description: "Orders that are being processed or delivered.",
      className: "border-emerald-200 bg-emerald-50/40",
    },
    {
      key: "completed",
      title: "Completed orders",
      description: "Orders that have been delivered.",
      className: "border-sky-200 bg-sky-50/40",
    },
    {
      key: "cancelled",
      title: "Cancelled orders",
      description: "Orders that were cancelled.",
      className: "border-rose-200 bg-rose-50/40",
    },
  ];

  return (
    <AppShell title="Orders">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-700">
              Order history
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-[#17211b]">
              Your orders
            </h1>
          </div>
          <button
            type="button"
            onClick={() => void loadOrders(page)}
            disabled={loading}
            className="min-h-11 rounded-2xl border border-stone-300 bg-white px-4 text-sm font-bold text-stone-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Refresh
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-6 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        {loading ? (
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                className="h-52 animate-pulse rounded-[1.5rem] bg-stone-200"
              />
            ))}
          </div>
        ) : data && data.orders.length === 0 ? (
          <div className="mt-6 rounded-[2rem] border border-dashed border-stone-300 bg-white px-6 py-16 text-center">
            <p className="text-xl font-black text-[#17211b]">
              No orders yet
            </p>
            <p className="mt-2 text-sm text-stone-500">
              Browse restaurants and place your first order.
            </p>
          </div>
        ) : (
          <>
            <div className="mt-6 space-y-8">
              {orderSections.map((section) => {
                const orders = orderGroups[section.key];
                if (orders.length === 0) return null;

                return (
                  <section
                    key={section.key}
                    aria-labelledby={`orders-${section.key}-heading`}
                    className={`rounded-[1.75rem] border p-4 sm:p-5 ${section.className}`}
                  >
                    <div className="mb-4">
                      <h2
                        id={`orders-${section.key}-heading`}
                        className="text-lg font-black text-[#17211b]"
                      >
                        {section.title}
                        <span className="ml-2 text-sm font-bold text-stone-500">
                          ({orders.length})
                        </span>
                      </h2>
                      <p className="mt-1 text-sm text-stone-600">
                        {section.description}
                      </p>
                    </div>
                    <div className="grid gap-4 md:grid-cols-2">
                      {orders.map((order) => (
                        <OrderCard
                          key={order.id}
                          order={order}
                          variant={section.key}
                        />
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
            {data && data.total > data.limit && (
              <div className="mt-6 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => void loadOrders(page - 1)}
                  disabled={page <= 1}
                  className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-bold text-stone-700 disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="text-sm font-bold text-stone-500">
                  Page {page} of {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => void loadOrders(page + 1)}
                  disabled={page >= totalPages}
                  className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-bold text-stone-700 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
