"use client";

import type { RefObject } from "react";
import {
  extractToolExecutions,
  getChatText,
  type ChatMessage,
} from "../../lib/client/chat";
import { ToolExecutionTimeline } from "./ToolExecutionTimeline";
import { RestaurantResultCard } from "./RestaurantResultCard";
import { MenuResultList } from "./MenuResultList";
import { OrderSuccessConfirmation } from "../success/OrderSuccessConfirmation";
import type { PlacedOrderConfirmation } from "../../lib/client/order-approval";

export function ChatMessageList({
  messages,
  orderConfirmations,
  streaming,
  onRetry,
  endRef,
}: {
  messages: ChatMessage[];
  orderConfirmations: Record<string, PlacedOrderConfirmation>;
  streaming: boolean;
  onRetry: () => void;
  endRef: RefObject<HTMLDivElement | null>;
}) {
  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard permissions are optional; the message remains readable.
    }
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
      <div className="mx-auto max-w-4xl space-y-5">
        {messages.map((message) => {
          const text = getChatText(message);
          const isUser = message.role === "user";
          const placedOrder = orderConfirmations[message.id];
          const isAssistantError = !isUser && text.includes("temporarily unavailable");
          const toolExecutions = isUser
            ? []
            : extractToolExecutions(message);
          const restaurants = toolExecutions.flatMap(
            (execution) => execution.restaurants,
          );
          const dishes = toolExecutions.flatMap(
            (execution) => execution.dishes,
          );

          return (
            <article
              key={message.id}
              className={`flex ${isUser ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[92%] rounded-[1.35rem] px-3 py-3 text-sm leading-7 sm:max-w-[78%] sm:px-4 ${
                  isUser
                    ? "rounded-br-md bg-emerald-700 text-white"
                    : "rounded-bl-md border border-stone-200 bg-white text-stone-700 shadow-sm"
                }`}
              >
                {!isUser && (
                  <p className="mb-1 text-xs font-black text-emerald-700">
                    Twiggy
                  </p>
                )}
                {!isUser && toolExecutions.length > 0 && (
                  <ToolExecutionTimeline executions={toolExecutions} />
                )}
                {!isUser && restaurants.length > 0 && (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {restaurants.slice(0, 6).map((restaurant, index) => (
                      <RestaurantResultCard
                        key={restaurant.id ?? `${restaurant.name}-${index}`}
                        restaurant={restaurant}
                      />
                    ))}
                  </div>
                )}
                {!isUser && dishes.length > 0 && (
                  <MenuResultList dishes={dishes} />
                )}
                {placedOrder ? (
                  <div className="mt-3">
                    <OrderSuccessConfirmation
                      key={placedOrder.id}
                      order={placedOrder}
                      compact
                    />
                  </div>
                ) : (
                  <p className="whitespace-pre-wrap">{text}</p>
                )}
                {!isUser && text && !streaming && (
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void copyText(text)}
                      className="text-xs font-bold text-stone-400 hover:text-stone-700"
                    >
                      Copy
                    </button>
                    {isAssistantError && (
                      <button
                        type="button"
                        onClick={onRetry}
                        className="text-xs font-bold text-emerald-700"
                      >
                        Retry
                      </button>
                    )}
                  </div>
                )}
              </div>
            </article>
          );
        })}
        {streaming && (
          <div className="flex justify-start" aria-live="polite">
            <div className="rounded-[1.35rem] rounded-bl-md border border-stone-200 bg-white px-4 py-3 shadow-sm">
              <div className="flex gap-1.5" aria-label="Twiggy is responding">
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-600" />
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400 [animation-delay:150ms]" />
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-300 [animation-delay:300ms]" />
              </div>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>
    </div>
  );
}
