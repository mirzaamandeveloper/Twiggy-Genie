"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";

export function ChatComposer({
  disabled,
  streaming,
  onSend,
  onStop,
}: {
  disabled: boolean;
  streaming: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
}) {
  const [text, setText] = useState("");

  function submit() {
    const trimmed = text.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed);
    setText("");
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    submit();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="border-t border-stone-200 bg-white p-3 sm:p-4"
    >
      <div className="mx-auto flex max-w-4xl items-end gap-2">
        <label htmlFor="chat-message" className="sr-only">
          Message Twiggy Genie
        </label>
        <textarea
          id="chat-message"
          rows={1}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKeyDown}
          maxLength={4_000}
          placeholder="Ask Twiggy what you are craving..."
          className="max-h-32 min-h-12 flex-1 resize-none rounded-2xl border border-stone-300 bg-stone-50 px-4 py-3 text-sm leading-6 outline-none transition focus:border-emerald-600 focus:bg-white focus:ring-4 focus:ring-emerald-100"
        />
        {streaming ? (
          <button
            type="button"
            onClick={onStop}
            className="min-h-12 shrink-0 rounded-2xl border border-red-200 px-3 text-sm font-bold text-red-700 hover:bg-red-50 sm:px-4"
          >
            Stop
          </button>
        ) : (
          <button
            type="submit"
            disabled={disabled || !text.trim()}
            className="min-h-12 shrink-0 rounded-2xl bg-emerald-700 px-4 text-sm font-bold text-white shadow-[0_10px_24px_rgba(5,150,105,.16)] disabled:cursor-not-allowed disabled:opacity-50 sm:px-5"
          >
            Send
          </button>
        )}
      </div>
    </form>
  );
}
