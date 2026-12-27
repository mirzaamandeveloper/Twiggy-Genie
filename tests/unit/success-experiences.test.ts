import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CartSuccessNotification } from "../../components/success/CartSuccessNotification";
import { OrderCancellationConfirmation } from "../../components/success/OrderCancellationConfirmation";
import { OrderSuccessConfirmation } from "../../components/success/OrderSuccessConfirmation";
import type { OrderSummary } from "../../lib/client/orders";
import type { PlacedOrderConfirmation } from "../../lib/client/order-approval";

const placedOrder: PlacedOrderConfirmation = {
  id: "00000000-0000-4000-8000-000000000001",
  orderNumber: "TG-ACTUAL",
  restaurantName: "Actual Restaurant",
  total: 780,
  status: "PLACED",
};

const cancelledOrder: OrderSummary = {
  id: placedOrder.id,
  orderNumber: "TG-ACTUAL",
  userId: "00000000-0000-4000-8000-000000000002",
  cartId: null,
  restaurantId: "R001",
  restaurantName: "Actual Restaurant",
  status: "CANCELLED",
  subtotal: 780,
  total: 780,
  deliveryContactName: "Test User",
  deliveryAddress: "Test Address",
  deliveryCity: "Bengaluru",
  deliveryLatitude: null,
  deliveryLongitude: null,
  estimatedDeliveryMinutes: null,
  placedAt: "2026-12-27T08:00:00.000Z",
  statusChangedAt: "2026-12-27T08:10:00.000Z",
  createdAt: "2026-12-27T08:00:00.000Z",
  updatedAt: "2026-12-27T08:10:00.000Z",
};

describe("success confirmation experiences", () => {
  it("renders cart success with the confirmed dish and cart count", () => {
    const markup = renderToStaticMarkup(
      createElement(CartSuccessNotification, {
        dishName: "Paneer Tikka",
        itemCount: 3,
        onDismiss: () => {},
      }),
    );

    expect(markup).toContain('role="status"');
    expect(markup).toContain("Added to your cart!");
    expect(markup).toContain("Paneer Tikka");
    expect(markup).toContain("Cart now has 3 items.");
    expect(markup).toContain('aria-label="Dismiss cart success"');
    expect(markup).toContain("success-notice-enter");
    expect(markup).toContain('href="/cart"');
    expect(markup).toContain('aria-label="Open cart"');
    expect(markup).toContain("focus-visible:outline");
    const linkEnd = markup.indexOf("</a>");
    const dismissButton = markup.indexOf("<button");
    expect(linkEnd).toBeGreaterThan(-1);
    expect(dismissButton).toBeGreaterThan(linkEnd);
  });

  it("renders actual placement details and navigation destinations", () => {
    const mainMarkup = renderToStaticMarkup(
      createElement(OrderSuccessConfirmation, { order: placedOrder }),
    );
    const chatMarkup = renderToStaticMarkup(
      createElement(OrderSuccessConfirmation, {
        order: placedOrder,
        compact: true,
      }),
    );

    expect(mainMarkup).toContain("Order placed successfully!");
    expect(chatMarkup).toContain("Your order has been placed!");
    for (const markup of [mainMarkup, chatMarkup]) {
      expect(markup).toContain(placedOrder.id);
      expect(markup).toContain(placedOrder.restaurantName);
      expect(markup).toContain("₹780");
      expect(markup).toContain("Placed");
      expect(markup).toContain(
        `href="/orders/${encodeURIComponent(placedOrder.id)}"`,
      );
      expect(markup).toContain('href="/orders"');
      expect(markup).toContain('role="status"');
      expect(markup).toContain("focus-visible:outline");
    }
    expect(mainMarkup).toContain("success-confetti");
    expect(chatMarkup).not.toContain("success-confetti");
    for (const markup of [mainMarkup, chatMarkup]) {
      expect(markup).toContain("success-order-copy");
      expect(markup).toContain("success-order-details");
      expect(markup).toContain("success-order-actions");
      expect(markup).not.toContain("Dismiss");
    }
  });

  it("stages the order success animation over several seconds without looping", () => {
    const css = readFileSync(
      resolve(process.cwd(), "app/globals.css"),
      "utf8",
    );

    expect(css).toMatch(
      /\.success-order-copy\s*\{[^}]*500ms 1\.05s[^}]*both/,
    );
    expect(css).toMatch(
      /\.success-order-details\s*\{[^}]*500ms 1\.75s[^}]*both/,
    );
    expect(css).toMatch(
      /\.success-order-actions\s*\{[^}]*500ms 2\.35s[^}]*both/,
    );
    expect(css).toMatch(
      /\.success-confetti span\s*\{[^}]*3300ms[^}]*both/,
    );
    expect(css).not.toMatch(
      /\.success-(?:order|confetti)[^{]*\{[^}]*infinite/,
    );
    const reducedMotion = css.slice(
      css.indexOf("@media (prefers-reduced-motion: reduce)"),
    );
    expect(reducedMotion).toMatch(
      /\.success-confetti\s*\{[^}]*display:\s*none/,
    );
    expect(reducedMotion).toMatch(
      /\.success-order-copy,[\s\S]*?animation:\s*none !important;[\s\S]*?opacity:\s*1;/,
    );
    expect(reducedMotion).toMatch(
      /\.success-checkmark-path\s*\{[^}]*stroke-dashoffset:\s*0;/,
    );
  });

  it("renders cancellation as a calm confirmed state with actual status", () => {
    const markup = renderToStaticMarkup(
      createElement(OrderCancellationConfirmation, { order: cancelledOrder }),
    );

    expect(markup).toContain('role="status"');
    expect(markup).toContain("Order cancelled successfully");
    expect(markup).toContain("Your order has been cancelled.");
    expect(markup).toContain(cancelledOrder.id);
    expect(markup).toContain(cancelledOrder.restaurantName);
    expect(markup).toContain("Cancelled");
    expect(markup).toContain('href="/orders"');
    expect(markup).toContain('href="/restaurants"');
    expect(markup).toContain("focus-visible:outline");
  });
});
