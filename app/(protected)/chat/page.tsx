"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "../../../components/app/AppShell";
import { ChatComposer } from "../../../components/chat/ChatComposer";
import { ChatMessageList } from "../../../components/chat/ChatMessageList";
import { OrderApprovalPanel, type ChatApprovalPreview } from "../../../components/orders/OrderApprovalPanel";
import { CartSuccessNotification } from "../../../components/success/CartSuccessNotification";
import { useSession } from "../../../components/auth/SessionProvider";
import {
  CHAT_MAX_MESSAGES,
  ChatRequestError,
  createAssistantChatMessage,
  createChatTransport,
  createUserChatMessage,
  extractToolExecutions,
  getChatText,
  streamChatResponse,
  validateChatText,
  type ChatMessage,
} from "../../../lib/client/chat";
import { fetchCart, type CartView } from "../../../lib/client/commerce";
import { claimSuccessOnce } from "../../../lib/client/success";
import type { PlacedOrderConfirmation } from "../../../lib/client/order-approval";

const suggestedPrompts = [
  "Find vegetarian food under ₹300.",
  "Show me Jain-friendly restaurants.",
  "Find open restaurants in Hyderabad.",
  "Help me choose dinner.",
];

export default function ChatPage() {
  const { profile, refreshSession } = useSession();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const [cart, setCart] = useState<CartView | null>(null);
  const [cartSuccess, setCartSuccess] = useState<{
    toolCallId: string;
    dishName?: string;
    itemCount?: number;
  } | null>(null);
  const [orderConfirmations, setOrderConfirmations] = useState<
    Record<string, PlacedOrderConfirmation>
  >({});
  const [chatApproval, setChatApproval] = useState<{
    handle: string;
    preview: ChatApprovalPreview;
    requiresHighValueApproval: boolean;
  } | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const syncedToolIdsRef = useRef(new Set<string>());
  const reportedOrderIdsRef = useRef(new Set<string>());
  const endRef = useRef<HTMLDivElement>(null);
  const transport = useMemo(() => createChatTransport(), []);

  useEffect(() => {
    let active = true;
    void fetchCart().then((result) => {
      if (active && result.ok) setCart(result.cart);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "end",
    });
  }, [messages, streaming]);

  async function submitText(
    text: string,
    baseMessages: ChatMessage[] = messages,
  ) {
    const validationError = validateChatText(text);
    if (validationError) {
      setError(validationError);
      return;
    }
    if (streaming) return;

    setError("");
    const userMessage = createUserChatMessage(text);
    const assistantMessage = createAssistantChatMessage("");
    const nextMessages = [...baseMessages, userMessage, assistantMessage].slice(
      -CHAT_MAX_MESSAGES,
    );
    setMessages(nextMessages);
    setStreaming(true);

    const requestMessages = [...baseMessages, userMessage].slice(
      -CHAT_MAX_MESSAGES,
    );
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      await streamChatResponse({
        transport,
        messages: requestMessages,
        chatId: "twiggy-current-chat",
        abortSignal: controller.signal,
        onUpdate: (assistantUpdate) => {
          const approval = assistantUpdate.metadata?.orderApproval;
          if (approval) {
            setChatApproval({
              handle: approval.handle,
              preview: approval.preview as unknown as ChatApprovalPreview,
              requiresHighValueApproval:
                approval.requiresHighValueApproval ?? false,
            });
          }
          for (const execution of extractToolExecutions(assistantUpdate)) {
            if (
              execution.name === "add_to_cart" &&
              execution.status !== "completed"
            ) {
              setCartSuccess(null);
            }
            if (
              execution.status === "completed" &&
              (execution.name === "add_to_cart" ||
                execution.name === "view_cart") &&
              claimSuccessOnce(syncedToolIdsRef.current, execution.key)
            ) {
              const successfulAddition =
                execution.name === "add_to_cart" && execution.succeeded;
              if (
                execution.name === "add_to_cart" &&
                !execution.succeeded
              ) {
                setCartSuccess(null);
              }
              if (successfulAddition) {
                setCartSuccess({
                  toolCallId: execution.key,
                  ...(execution.addedDishName
                    ? { dishName: execution.addedDishName }
                    : {}),
                });
              }
              void fetchCart().then((result) => {
                if (!result.ok) return;
                setCart(result.cart);
                if (successfulAddition) {
                  const itemCount =
                    result.cart?.items.reduce(
                      (count, item) => count + item.quantity,
                      0,
                    ) ?? 0;
                  setCartSuccess((current) =>
                    current?.toolCallId === execution.key
                      ? { ...current, itemCount }
                      : current,
                  );
                }
              });
            }
          }
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantMessage.id
                ? ({
                    ...assistantUpdate,
                    id: assistantMessage.id,
                    role: "assistant",
                  } as ChatMessage)
                : message,
            ),
          );
        },
      });
      setMessages((current) =>
        current.map((message) =>
          message.id === assistantMessage.id
            ? {
                ...message,
                parts: message.parts.map((part) =>
                  part.type === "text"
                    ? { ...part, state: "done" as const }
                    : part,
                ),
              }
            : message,
        ),
      );
    } catch (caught) {
      if (controller.signal.aborted) {
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantMessage.id
              ? {
                  ...message,
                  parts: [
                    {
                      type: "text",
                      text: getChatText(message) || "Response stopped.",
                      state: "done",
                    },
                  ],
                }
              : message,
          ),
        );
      } else if (
        caught instanceof ChatRequestError &&
        caught.status === 401
      ) {
        await refreshSession();
        setError("Your session has expired. Sign in again to continue.");
        setMessages((current) => current.filter((message) =>
          message.id !== assistantMessage.id,
        ));
      } else if (
        caught instanceof ChatRequestError &&
        caught.status === 403
      ) {
        setError("This chat request could not be verified. Refresh and try again.");
      } else {
        setError(
          caught instanceof ChatRequestError
            ? caught.message
            : "The network request failed. Please try again.",
        );
      }
    } finally {
      abortControllerRef.current = null;
      setStreaming(false);
    }
  }

  function stopGeneration() {
    abortControllerRef.current?.abort();
  }

  function newChat() {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    syncedToolIdsRef.current.clear();
    setMessages([]);
    setCartSuccess(null);
    setOrderConfirmations({});
    setError("");
    setStreaming(false);
    setChatApproval(null);
  }

  function retry() {
    const lastUser = [...messages]
      .reverse()
      .find((message) => message.role === "user");
    if (!lastUser) return;
    const lastUserIndex = messages.lastIndexOf(lastUser);
    const baseMessages = messages.slice(0, lastUserIndex + 1);
    setMessages(baseMessages);
    void submitText(getChatText(lastUser), baseMessages);
  }

  const cartItemCount =
    cart?.items.reduce((total, item) => total + item.quantity, 0) ?? 0;

  return (
    <AppShell title="AI Chat">
      <div className="flex h-[calc(100dvh-64px-68px-env(safe-area-inset-bottom))] min-h-[420px] flex-col lg:h-[calc(100dvh-80px)] lg:min-h-[560px]">
        <div className="border-b border-stone-200 bg-white/80 px-4 py-3 sm:px-6">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
            <Link
              href="/cart"
              className="inline-flex min-h-11 items-center rounded-2xl border border-emerald-200 bg-emerald-50 px-4 text-sm font-bold text-emerald-800"
            >
              <span key={cartItemCount} className="inline-block cart-count-pulse">
                Cart · {cartItemCount} · ₹{cart?.total ?? 0}
              </span>
            </Link>
            <button
              type="button"
              onClick={newChat}
              disabled={messages.length === 0}
              className="min-h-11 rounded-2xl border border-stone-300 px-4 text-sm font-bold text-stone-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              New chat
            </button>
          </div>
        </div>

        {cartSuccess && (
          <div className="mx-auto w-full max-w-4xl px-4 pt-3 sm:px-6">
            <CartSuccessNotification
              dishName={cartSuccess.dishName}
              itemCount={cartSuccess.itemCount}
              onDismiss={() => setCartSuccess(null)}
            />
          </div>
        )}

        {messages.length === 0 ? (
          <div className="flex min-h-0 flex-1 items-center overflow-y-auto px-4 py-8 sm:px-6">
            <div className="mx-auto w-full max-w-4xl">
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-700 text-sm font-black text-white">
                  TG
                </span>
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-700">
                    Twiggy is ready
                  </p>
                  <h1 className="mt-1 text-2xl font-black tracking-tight text-[#17211b] sm:text-3xl">
                    What are you craving?
                  </h1>
                </div>
              </div>
              {profile && (
                <p className="mt-5 max-w-2xl text-sm leading-6 text-stone-600">
                  Your saved preferences can guide this conversation
                  {profile.city ? ` in ${profile.city}` : ""}.
                </p>
              )}
              <div className="mt-7 grid gap-3 sm:grid-cols-2">
                {suggestedPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void submitText(prompt)}
                    disabled={streaming}
                    className="min-h-16 rounded-2xl border border-stone-200 bg-white p-4 text-left text-sm font-bold text-stone-700 shadow-sm transition hover:border-emerald-200 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <ChatMessageList
            messages={messages}
            orderConfirmations={orderConfirmations}
            streaming={streaming}
            onRetry={retry}
            endRef={endRef}
          />
        )}

        {chatApproval && (
          <div className="mx-auto w-[calc(100%-2rem)] max-w-4xl">
            <OrderApprovalPanel
              mode="chat"
              handle={chatApproval.handle}
              preview={chatApproval.preview}
              requiresHighValueApproval={
                chatApproval.requiresHighValueApproval
              }
              onPlaced={(order) => {
                setChatApproval(null);
                setError("");
                if (!claimSuccessOnce(reportedOrderIdsRef.current, order.id)) {
                  return;
                }
                const messageId = `order-confirmation-${order.id}`;
                setOrderConfirmations((current) => ({
                  ...current,
                  [messageId]: order,
                }));
                setMessages((current) =>
                  current.some((message) => message.id === messageId)
                    ? current
                    : [
                        ...current,
                        {
                          id: messageId,
                          role: "assistant",
                          parts: [
                            {
                              type: "text",
                              text: "Your order has been placed!",
                              state: "done",
                            },
                          ],
                        } as ChatMessage,
                    ],
                );
              }}
              onInvalidated={(message) => {
                setChatApproval(null);
                setError(`${message} Request a fresh preview.`);
              }}
            />
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mx-auto mb-2 w-[calc(100%-2rem)] max-w-4xl rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        <ChatComposer
          disabled={streaming}
          streaming={streaming}
          onSend={(text) => void submitText(text)}
          onStop={stopGeneration}
        />
      </div>
    </AppShell>
  );
}
