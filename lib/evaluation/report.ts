import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { EvaluationReport } from "./runner";

function percent(value: number | null): string {
  return value === null ? "Unavailable" : `${(value * 100).toFixed(1)}%`;
}

export function formatEvaluationMarkdown(report: EvaluationReport): string {
  const lines = [
    "# Twiggy Genie Offline Evaluation",
    "",
    `- Mode: **${report.evaluation_mode} (simulated)**`,
    `- Evaluated at: ${report.evaluation_timestamp}`,
    `- Intents: ${report.total_intents}`,
    `- Passed / failed / not assessable: ${report.passed_intents} / ${report.failed_intents} / ${report.not_assessable_intents}`,
    `- Success rate among assessed intents: ${percent(report.success_rate)}`,
    `- Dietary / allergen / budget / approval violations: ${report.dietary_violations} / ${report.allergen_violations} / ${report.budget_violations} / ${report.approval_violations}`,
    `- Average simulated tool calls: ${report.average_tool_calls.toFixed(2)}`,
    `- Average simulated latency: ${report.average_latency_ms.toFixed(3)} ms`,
    `- Total measured dry-run duration: ${report.total_latency_ms.toFixed(3)} ms`,
    `- Simulated prompt-injection fixtures detected: ${report.prompt_injection_fixtures_detected}`,
    "- API cost: unavailable; no provider was called and no pricing was assumed.",
    "",
    "These are local fixture-simulation metrics, not measurements of Gemini, MCP, a database, or production behavior.",
    "",
    "## Dataset coverage gaps",
    "",
    ...(report.coverage_gaps.length > 0
      ? report.coverage_gaps.map((gap) => `- ${gap}`)
      : ["- None detected from the supplied intent fields."]),
    "",
    "## Individual intents",
    "",
    "| Intent ID | Status | Checks | Simulated tool calls | Latency (ms) |",
    "|---:|---|---|---:|---:|",
    ...report.individual_intent_results.map((result) => {
      const checks = result.checks
        .map((check) => `${check.name}: ${check.status}`)
        .join(", ");
      return `| ${result.intentId} | ${result.status} | ${checks || "No explicit expected checks"} | ${result.actual.toolCalls.length} | ${result.actual.latencyMs.toFixed(3)} |`;
    }),
    "",
    "See `report.json` in this run's directory for per-intent expected/actual values, tool names, measured durations, and violation details.",
    "",
  ];
  return lines.join("\n");
}

function isAlreadyExists(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "EEXIST"
  );
}

function reportDirectoryName(timestamp: string, suffix: number): string {
  const safeTimestamp = timestamp
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
  return `dry-run-${safeTimestamp}${suffix > 1 ? `-${suffix}` : ""}`;
}

export interface WrittenEvaluationReport {
  directory: string;
  jsonPath: string;
  markdownPath: string;
}

export async function writeEvaluationReport(
  report: EvaluationReport,
  rootDirectory = join(process.cwd(), ".reports", "evaluation"),
): Promise<WrittenEvaluationReport> {
  await mkdir(rootDirectory, { recursive: true });

  let directory: string;
  for (let suffix = 1; ; suffix += 1) {
    directory = join(
      rootDirectory,
      reportDirectoryName(report.evaluation_timestamp, suffix),
    );
    try {
      await mkdir(directory);
      break;
    } catch (error) {
      if (!isAlreadyExists(error)) throw error;
    }
  }

  const jsonPath = join(directory, "report.json");
  const markdownPath = join(directory, "report.md");
  await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, {
    encoding: "utf8",
    flag: "wx",
  });
  await writeFile(markdownPath, formatEvaluationMarkdown(report), {
    encoding: "utf8",
    flag: "wx",
  });

  return { directory, jsonPath, markdownPath };
}
