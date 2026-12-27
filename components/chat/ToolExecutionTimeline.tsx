"use client";

import type { ToolExecution } from "../../lib/client/chat";

export function ToolExecutionTimeline({
  executions,
}: {
  executions: ToolExecution[];
}) {
  if (executions.length === 0) return null;

  return (
    <div
      className="mt-3 space-y-2"
      aria-label="Tool execution timeline"
      aria-live="polite"
    >
      {executions.map((execution) => (
        <div
          key={execution.key}
          className="rounded-2xl border border-stone-200 bg-stone-50 px-3 py-3"
        >
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-black text-stone-700">
              {execution.name.replaceAll("_", " ")}
            </p>
            <span
              className={`rounded-full px-2 py-1 text-[10px] font-black uppercase tracking-wide ${
                execution.status === "completed"
                  ? "bg-emerald-100 text-emerald-800"
                  : execution.status === "failed"
                    ? "bg-red-100 text-red-800"
                    : "bg-amber-100 text-amber-800"
              }`}
            >
              {execution.status}
            </span>
          </div>
          <p className="mt-2 text-xs leading-5 text-stone-500">
            {execution.summary}
          </p>
        </div>
      ))}
    </div>
  );
}
