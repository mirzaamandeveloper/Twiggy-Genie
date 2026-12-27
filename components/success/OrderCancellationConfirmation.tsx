import Link from "next/link";
import type { OrderSummary } from "../../lib/client/orders";
import { OrderStatusBadge } from "../orders/OrderStatusBadge";
import { SuccessCheckmark } from "./SuccessCheckmark";

export function OrderCancellationConfirmation({
  order,
}: {
  order: OrderSummary;
}) {
  return (
    <section
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="success-notice-enter rounded-[1.75rem] border border-teal-200 bg-gradient-to-br from-white to-teal-50 p-5 shadow-[0_16px_45px_rgba(23,60,42,.1)] sm:p-6"
    >
      <div className="flex items-start gap-4">
        <div className="success-ripple grid h-14 w-14 shrink-0 place-items-center rounded-full bg-teal-700">
          <SuccessCheckmark />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-black uppercase tracking-[0.16em] text-teal-800">
            Cancellation confirmed
          </p>
          <h2 className="mt-1 text-xl font-black text-[#17211b]">
            Order cancelled successfully
          </h2>
          <p className="mt-1 text-sm text-stone-600">
            Your order has been cancelled.
          </p>
          <dl className="mt-4 grid gap-3 rounded-2xl bg-white/80 p-4 text-sm sm:grid-cols-3">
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
              <dt className="text-xs font-bold text-stone-400">Final status</dt>
              <dd className="mt-1">
                <OrderStatusBadge status={order.status} />
              </dd>
            </div>
          </dl>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row">
            <Link
              href="/orders"
              className="inline-flex min-h-11 items-center justify-center rounded-2xl bg-teal-800 px-5 text-sm font-bold text-white transition hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-900"
            >
              View my orders
            </Link>
            <Link
              href="/restaurants"
              className="inline-flex min-h-11 items-center justify-center rounded-2xl border border-teal-200 bg-white px-5 text-sm font-bold text-teal-900 transition hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-900"
            >
              Back to restaurants
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
