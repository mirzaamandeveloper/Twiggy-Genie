export function RestaurantAvailabilityBadge({
  openNow,
}: {
  openNow: boolean | null | undefined;
}) {
  const label =
    openNow === true
      ? "Open"
      : openNow === false
        ? "Closed"
        : "Status unavailable";
  const colorClass =
    openNow === true
      ? "bg-emerald-100 text-emerald-800"
      : openNow === false
        ? "bg-rose-100 text-rose-800"
        : "bg-stone-100 text-stone-600";

  return (
    <span
      className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${colorClass}`}
    >
      {label}
    </span>
  );
}
