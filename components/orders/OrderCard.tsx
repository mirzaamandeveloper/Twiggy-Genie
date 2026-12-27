import Link from "next/link";
import {
  statusLabel,
  type OrderGroups,
  type OrderSummary,
} from "../../lib/client/orders";
import { OrderStatusBadge } from "./OrderStatusBadge";

const variantStyles: Record<keyof OrderGroups, string> = {
  active: "border-emerald-200 bg-white",
  completed: "border-sky-200 bg-sky-50/30",
  cancelled: "border-rose-200 bg-rose-50/50",
};

export function OrderCard({
  order,
  variant = "active",
}: {
  order: OrderSummary;
  variant?: keyof OrderGroups;
}) {
  return (
    <article
      className={`min-w-0 rounded-[1.5rem] border p-5 shadow-sm ${variantStyles[variant]}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words text-xs font-bold uppercase tracking-[0.14em] text-stone-500">
            {order.orderNumber}
          </p>
          <h2 className="mt-2 break-words font-black text-[#17211b]">
            {order.restaurantName}
          </h2>
        </div>
        <OrderStatusBadge status={order.status} />
      </div>
      <p className="mt-4 text-sm text-stone-500">
        Placed {new Date(order.placedAt).toLocaleString()}
      </p>
      <p className="mt-2 break-all text-xs text-stone-500">
        Order ID: <span className="font-mono">{order.id}</span>
      </p>
      <div className="mt-5 flex items-end justify-between gap-4 border-t border-stone-200 pt-4">
        <div>
          <p className="text-xs text-stone-400">Status</p>
          <p className="mt-1 text-sm font-bold text-stone-700">
            {statusLabel(order.status)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-stone-400">Total</p>
          <p className="mt-1 text-lg font-black text-emerald-800">
            ₹{order.total}
          </p>
        </div>
      </div>
      <Link
        href={`/orders/${encodeURIComponent(order.id)}`}
        aria-label={`View order ${order.orderNumber}`}
        className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-2xl border border-emerald-200 bg-white/80 text-sm font-bold text-emerald-800 transition hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
      >
        View order
      </Link>
    </article>
  );
}
