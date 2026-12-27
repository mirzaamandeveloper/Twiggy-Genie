export function OrderSummary({
  subtotal,
  charges,
  total,
}: {
  subtotal: number;
  charges: Array<{ label: string; amount: number }>;
  total: number;
}) {
  return (
    <dl className="space-y-3 text-sm">
      <div className="flex justify-between gap-4">
        <dt className="text-stone-500">Subtotal</dt>
        <dd className="font-bold text-stone-800">₹{subtotal}</dd>
      </div>
      {charges.map((charge) => (
        <div key={charge.label} className="flex justify-between gap-4">
          <dt className="text-stone-500">{charge.label}</dt>
          <dd className="font-bold text-stone-800">₹{charge.amount}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-4 border-t border-stone-200 pt-4 text-base">
        <dt className="font-black text-[#17211b]">Total</dt>
        <dd className="font-black text-emerald-800">₹{total}</dd>
      </div>
    </dl>
  );
}
