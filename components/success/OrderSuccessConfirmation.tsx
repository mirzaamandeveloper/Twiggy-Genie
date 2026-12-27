import Link from "next/link";
import type { PlacedOrderConfirmation } from "../../lib/client/order-approval";
import { OrderStatusBadge } from "../orders/OrderStatusBadge";
import { SuccessCheckmark } from "./SuccessCheckmark";

export function OrderSuccessConfirmation({
  order,
  compact = false,
}: {
  order: PlacedOrderConfirmation;
  compact?: boolean;
}) {
  return (
    <section
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={`relative isolate overflow-hidden rounded-[1.75rem] border border-emerald-200 bg-gradient-to-br from-white via-emerald-50 to-amber-50 p-5 shadow-[0_18px_55px_rgba(23,60,42,.12)] ${
        compact ? "success-notice-enter" : "success-order-enter sm:p-7"
      }`}
    >
      {!compact && (
        <div className="success-confetti" aria-hidden="true">
          {Array.from({ length: 14 }, (_, index) => (
            <span key={index} style={{ left: `${5 + index * 7}%` }} />
          ))}
        </div>
      )}
      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-emerald-600 shadow-lg shadow-emerald-900/15 success-checkmark-pop">
          <SuccessCheckmark />
        </div>
        <div className="min-w-0 flex-1">
          <div className="success-order-copy">
            <p className="text-xs font-black uppercase tracking-[0.16em] text-emerald-700">
              Order confirmed
            </p>
            <h2 className="mt-1 text-xl font-black tracking-tight text-[#17211b] sm:text-2xl">
              {compact
                ? "Your order has been placed!"
                : "Order placed successfully!"}
            </h2>
            <p className="mt-1 text-sm text-stone-600">
              Your delicious food journey has started.
            </p>
          </div>
          <dl className="success-order-details mt-5 grid gap-3 rounded-2xl border border-white/90 bg-white/80 p-4 text-sm sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-xs font-bold text-stone-400">Order ID</dt>
              <dd className="mt-1 break-all font-bold text-stone-800">
                {order.id}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs font-bold text-stone-400">Restaurant</dt>
              <dd className="mt-1 truncate font-bold text-stone-800">
                {order.restaurantName}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-bold text-stone-400">Order total</dt>
              <dd className="mt-1 text-lg font-black text-emerald-800">
                ₹{order.total}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-bold text-stone-400">Status</dt>
              <dd className="mt-1">
                <OrderStatusBadge status={order.status} />
              </dd>
            </div>
          </dl>
          <div className="success-order-actions mt-5 flex flex-col gap-3 sm:flex-row">
            <Link
              href={`/orders/${encodeURIComponent(order.id)}`}
              className="inline-flex min-h-11 items-center justify-center rounded-2xl bg-emerald-700 px-5 text-sm font-bold text-white transition hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
            >
              Track your order
            </Link>
            <Link
              href="/orders"
              className="inline-flex min-h-11 items-center justify-center rounded-2xl border border-emerald-200 bg-white px-5 text-sm font-bold text-emerald-800 transition hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
            >
              View my orders
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
