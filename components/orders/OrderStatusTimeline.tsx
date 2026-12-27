import {
  statusLabel,
  type OrderStatus,
  type OrderStatusEvent,
} from "../../lib/client/orders";

const progressStatuses: OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

export function OrderStatusTimeline({
  status,
  statusHistory,
}: {
  status: OrderStatus;
  statusHistory: OrderStatusEvent[];
}) {
  if (status === "CANCELLED") {
    const latestCancel = statusHistory.find(
      (event) => event.toStatus === "CANCELLED",
    );
    return (
      <ol className="space-y-3" aria-label="Order status timeline">
        <li className="flex gap-3">
          <span className="mt-1 h-3 w-3 shrink-0 rounded-full bg-stone-500" />
          <div>
            <p className="text-sm font-black text-stone-800">Cancelled</p>
            {latestCancel && (
              <time className="mt-1 block break-words text-xs text-stone-500" dateTime={latestCancel.createdAt}>
                {new Date(latestCancel.createdAt).toLocaleString()}
              </time>
            )}
          </div>
        </li>
      </ol>
    );
  }

  const completedStatuses = new Set(
    statusHistory.map((event) => event.toStatus),
  );
  return (
    <ol className="space-y-3" aria-label="Order status timeline">
      {progressStatuses.map((timelineStatus) => {
        const event = statusHistory.find(
          (item) => item.toStatus === timelineStatus,
        );
        const completed = completedStatuses.has(timelineStatus);
        const current = !completed && status === timelineStatus;
        return (
          <li key={timelineStatus} className="flex gap-3">
            <span
              className={`mt-1 h-3 w-3 shrink-0 rounded-full ${
                completed
                  ? "bg-emerald-600"
                  : current
                    ? "bg-amber-500"
                    : "border-2 border-stone-300 bg-white"
              }`}
            />
            <div>
              <p
                className={`text-sm ${
                  completed || current
                    ? "font-black text-stone-800"
                    : "text-stone-400"
                }`}
              >
                {statusLabel(timelineStatus)}
              </p>
              {event && (
                <time
                  className="mt-1 block text-xs text-stone-500"
                  dateTime={event.createdAt}
                >
                  {new Date(event.createdAt).toLocaleString()}
                </time>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
