import {
  statusLabel,
  type OrderStatus,
} from "../../lib/client/orders";

export function OrderStatusBadge({
  status,
}: {
  status: OrderStatus;
}) {
  const styles: Record<OrderStatus, string> = {
    PLACED: "bg-sky-50 text-sky-800 border-sky-200",
    ACCEPTED: "bg-indigo-50 text-indigo-800 border-indigo-200",
    PREPARING: "bg-amber-50 text-amber-800 border-amber-200",
    OUT_FOR_DELIVERY: "bg-violet-50 text-violet-800 border-violet-200",
    DELIVERED: "bg-emerald-50 text-emerald-800 border-emerald-200",
    CANCELLED: "bg-rose-50 text-rose-800 border-rose-200",
  };
  return (
    <span
      className={`inline-flex rounded-full border px-3 py-1 text-xs font-black ${styles[status]}`}
    >
      {statusLabel(status)}
    </span>
  );
}
