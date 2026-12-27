import type { MenuToolResult } from "../../lib/client/chat";

export function MenuResultList({
  dishes,
}: {
  dishes: MenuToolResult[];
}) {
  if (dishes.length === 0) return null;

  return (
    <div className="mt-3 grid gap-2">
      {dishes.slice(0, 6).map((dish, index) => (
        <article
          key={dish.id ?? `${dish.name}-${index}`}
          className="rounded-2xl border border-stone-200 bg-white p-3"
        >
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm font-black text-[#17211b]">{dish.name}</p>
            {dish.price !== undefined && (
              <p className="shrink-0 text-sm font-black text-emerald-800">
                ₹{dish.price}
              </p>
            )}
          </div>
          <p className="mt-2 text-xs leading-5 text-stone-500">
            {[
              dish.vegType,
              dish.jainFriendly ? "Jain-friendly" : null,
              dish.spiceLevel !== undefined
                ? `Spice ${dish.spiceLevel}/5`
                : null,
              dish.prepMinutes !== undefined
                ? `${dish.prepMinutes} min`
                : null,
            ].filter(Boolean).join(" · ") || "Menu details available"}
          </p>
        </article>
      ))}
      {dishes.length > 6 && (
        <p className="text-xs font-bold text-stone-400">
          +{dishes.length - 6} more menu items
        </p>
      )}
    </div>
  );
}
