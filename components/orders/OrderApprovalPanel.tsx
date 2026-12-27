"use client";

import { useRef, useState } from "react";
import {
  approveHighValueOrder,
  approveOrdinaryOrder,
  parsePlacedOrder,
  placeApprovedOrder,
  requiresHighValueApproval,
  submitChatApproval,
  type DirectOrderPreview,
  type PlacedOrderConfirmation,
} from "../../lib/client/order-approval";
import { claimSuccessOnce } from "../../lib/client/success";

export interface ChatApprovalPreview {
  restaurant: { id: string; name: string };
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  subtotal: number;
  charges: Array<{ label: string; amount: number }>;
  total: number;
  estimated_delivery: {
    available: boolean;
    approximate: boolean;
    minutes: number | null;
    distance_km: number | null;
  };
  expires_at: string;
}

type ApprovalProps =
  | {
      mode: "direct";
      preview: DirectOrderPreview;
      deliveryAddress?: string | null;
      onPlaced: (order: PlacedOrderConfirmation) => void;
      onInvalidated: (message: string) => void;
    }
  | {
      mode: "chat";
      handle: string;
      preview: ChatApprovalPreview;
      requiresHighValueApproval: boolean;
      onPlaced: (order: PlacedOrderConfirmation) => void;
      onInvalidated: (message: string) => void;
    };

export function OrderApprovalPanel(props: ApprovalProps) {
  const [ordinaryApproved, setOrdinaryApproved] = useState(false);
  const [highValueApproved, setHighValueApproved] = useState(false);
  const [highValueHandle, setHighValueHandle] = useState<string | null>(null);
  const [busy, setBusy] = useState<"ordinary" | "high" | "place" | null>(null);
  const [error, setError] = useState("");
  const [placed, setPlaced] = useState(false);
  const requestInFlightRef = useRef(false);
  const placementInFlightRef = useRef(false);
  const reportedOrderIdsRef = useRef(new Set<string>());

  const total =
    props.mode === "direct" ? props.preview.total : props.preview.total;
  const needsHighValue =
    props.mode === "direct"
      ? requiresHighValueApproval(total)
      : props.requiresHighValueApproval || requiresHighValueApproval(total);

  function completePlacement(value: unknown): boolean {
    const order = parsePlacedOrder(
      value,
      props.preview.restaurant.name,
    );
    if (!order) {
      setError("The order response was incomplete. Refresh before continuing.");
      return false;
    }
    setPlaced(true);
    if (claimSuccessOnce(reportedOrderIdsRef.current, order.id)) {
      props.onPlaced(order);
    }
    return true;
  }

  async function approveDirectOrdinary() {
    if (
      props.mode !== "direct" ||
      busy ||
      placed ||
      requestInFlightRef.current
    ) return;
    requestInFlightRef.current = true;
    setBusy("ordinary");
    setError("");
    const result = await approveOrdinaryOrder(props.preview.confirmationId);
    setBusy(null);
    requestInFlightRef.current = false;
    if (!result.ok) {
      setError(result.error);
      if (
        /expired|invalid|stale|cart changed|preview/i.test(result.error)
      ) {
        props.onInvalidated(result.error);
      }
      return;
    }
    setOrdinaryApproved(true);
  }

  async function approveDirectHighValue() {
    if (
      props.mode !== "direct" ||
      !ordinaryApproved ||
      busy ||
      placed ||
      requestInFlightRef.current
    ) return;
    requestInFlightRef.current = true;
    setBusy("high");
    setError("");
    const result = await approveHighValueOrder(props.preview.confirmationId);
    setBusy(null);
    requestInFlightRef.current = false;
    if (!result.ok) {
      setError(result.error);
      if (
        /expired|invalid|stale|cart changed|preview/i.test(result.error)
      ) {
        props.onInvalidated(result.error);
      }
      return;
    }
    setHighValueApproved(true);
  }

  async function placeDirectOrder() {
    if (
      props.mode !== "direct" ||
      busy ||
      placed ||
      placementInFlightRef.current
    ) return;
    if (!ordinaryApproved) return;
    if (needsHighValue && !highValueApproved) return;
    placementInFlightRef.current = true;
    setBusy("place");
    setError("");
    const result = await placeApprovedOrder(props.preview.confirmationId);
    setBusy(null);
    if (!result.ok) {
      placementInFlightRef.current = false;
      setError(result.error);
      if (
        /expired|invalid|stale|cart changed|preview/i.test(result.error)
      ) {
        props.onInvalidated(result.error);
      }
      return;
    }
    if (!completePlacement(result.order)) {
      placementInFlightRef.current = false;
    }
  }

  async function approveChatOrdinary() {
    if (
      props.mode !== "chat" ||
      busy ||
      placed ||
      requestInFlightRef.current
    ) return;
    requestInFlightRef.current = true;
    setBusy("ordinary");
    setError("");
    const result = await submitChatApproval(props.handle);
    setBusy(null);
    requestInFlightRef.current = false;
    if (!result.ok) {
      setError(result.error);
      if (result.status === 401) {
        props.onInvalidated("Your session has expired. Sign in again.");
      } else if (
        /expired|invalid|stale|cart changed|preview/i.test(result.error)
      ) {
        props.onInvalidated(result.error);
      }
      return;
    }
    if (result.result.approvalRequired === "high_value") {
      if (!result.result.handle) {
        setError("The high-value approval could not be started.");
        return;
      }
      setOrdinaryApproved(true);
      setHighValueHandle(result.result.handle);
      return;
    }
    if (!result.result.order) {
      setError("The order response was incomplete.");
      return;
    }
    if (!completePlacement(result.result.order)) return;
    setOrdinaryApproved(true);
  }

  async function approveChatHighValue() {
    if (
      props.mode !== "chat" ||
      !ordinaryApproved ||
      !highValueHandle ||
      busy ||
      placed ||
      requestInFlightRef.current
    ) {
      return;
    }
    requestInFlightRef.current = true;
    setBusy("high");
    setError("");
    const result = await submitChatApproval(highValueHandle);
    setBusy(null);
    requestInFlightRef.current = false;
    if (!result.ok) {
      setError(result.error);
      if (result.status === 401) {
        props.onInvalidated("Your session has expired. Sign in again.");
      } else if (
        /expired|invalid|stale|cart changed|preview/i.test(result.error)
      ) {
        props.onInvalidated(result.error);
      }
      return;
    }
    if (!result.result.order) {
      setError("The order response was incomplete.");
      return;
    }
    if (!completePlacement(result.result.order)) return;
    setHighValueApproved(true);
  }

  const items =
    props.mode === "direct"
      ? props.preview.items
      : props.preview.items.map((item) => ({
          name: item.name,
          quantity: item.quantity,
          lineTotal: item.line_total,
          unitPrice: item.unit_price,
        }));
  const charges =
    props.preview.charges ?? [];

  return (
    <section
      className="mt-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4"
      aria-label="Order approval"
    >
      <p className="text-xs font-black uppercase tracking-[0.16em] text-emerald-700">
        Order preview
      </p>
      <h3 className="mt-2 font-black text-[#17211b]">
        {props.preview.restaurant.name}
      </h3>
      <div className="mt-3 space-y-2">
        {items.map((item, index) => (
          <div
            key={`${item.name}-${index}`}
            className="flex items-start justify-between gap-3 text-xs"
          >
            <p className="text-stone-600">
              {item.quantity} × {item.name}
            </p>
            <p className="shrink-0 font-bold text-stone-800">
              ₹{item.lineTotal}
            </p>
          </div>
        ))}
      </div>

      {props.mode === "direct" &&
        props.deliveryAddress &&
        props.deliveryAddress.trim() && (
          <p className="mt-3 text-xs leading-5 text-stone-600">
            Deliver to: {props.deliveryAddress}
          </p>
        )}

      {charges.map((charge) => (
        <div
          key={charge.label}
          className="mt-2 flex justify-between gap-3 text-xs text-stone-600"
        >
          <span>{charge.label}</span>
          <span className="font-bold">₹{charge.amount}</span>
        </div>
      ))}
      <div className="mt-3 flex items-end justify-between gap-3 border-t border-emerald-200 pt-3">
        <span className="text-sm font-bold text-stone-600">Final total</span>
        <span className="text-xl font-black text-emerald-800">₹{total}</span>
      </div>

      {props.mode === "chat" &&
        props.preview.estimated_delivery.available &&
        props.preview.estimated_delivery.minutes !== null && (
          <p className="mt-3 text-xs font-bold text-emerald-800">
            Estimated delivery: {props.preview.estimated_delivery.minutes} min
          </p>
        )}
      {props.mode === "direct" &&
        props.preview.estimatedDelivery.available &&
        props.preview.estimatedDelivery.minutes !== null && (
          <p className="mt-3 text-xs font-bold text-emerald-800">
            Estimated delivery: {props.preview.estimatedDelivery.minutes} min
          </p>
        )}

      {error && (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs text-red-800"
        >
          {error}
        </p>
      )}
      {placed ? (
        <div
          role="status"
          className="mt-4 rounded-xl border border-emerald-300 bg-white px-3 py-3 text-sm font-bold text-emerald-800"
        >
          Order placed successfully.
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <button
            type="button"
            onClick={
              props.mode === "direct"
                ? approveDirectOrdinary
                : approveChatOrdinary
            }
            disabled={
              busy !== null ||
              ordinaryApproved
            }
            className="min-h-11 w-full rounded-2xl bg-emerald-700 px-4 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy === "ordinary"
              ? "Approving..."
              : ordinaryApproved
                ? "Ordinary approval recorded"
                : "Approve order"}
          </button>

          {needsHighValue && ordinaryApproved && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3">
              <p className="text-xs font-black uppercase tracking-[0.12em] text-amber-800">
                Additional high-value approval
              </p>
              <p className="mt-2 text-xs leading-5 text-amber-900">
                This exact server-calculated total is above ₹2,000:
                {" "}₹{total}
              </p>
              <button
                type="button"
                onClick={
                  props.mode === "direct"
                    ? approveDirectHighValue
                    : approveChatHighValue
                }
                disabled={busy !== null || highValueApproved}
                className="mt-3 min-h-11 w-full rounded-2xl border border-amber-300 bg-white px-4 text-sm font-bold text-amber-900 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy === "high"
                  ? "Approving high value..."
                  : highValueApproved
                    ? "High-value approval recorded"
                    : "Approve high-value order"}
              </button>
            </div>
          )}

          {props.mode === "direct" &&
            ordinaryApproved &&
            (!needsHighValue || highValueApproved) && (
              <button
                type="button"
                onClick={placeDirectOrder}
                disabled={busy !== null}
                className="min-h-12 w-full rounded-2xl bg-[#173c2a] px-4 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy === "place" ? "Placing order..." : "Place order"}
              </button>
            )}
        </div>
      )}
    </section>
  );
}
