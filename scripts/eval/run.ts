import {
  runEvaluation,
  validateEvaluationArguments,
} from "../../lib/evaluation/runner";
import { writeEvaluationReport } from "../../lib/evaluation/report";

async function main(): Promise<void> {
  validateEvaluationArguments(process.argv.slice(2));
  const report = await runEvaluation();
  const files = await writeEvaluationReport(report);

  console.log("DRY RUN evaluation complete (all metrics are simulated).");
  console.log(
    `Intents: ${report.total_intents}; passed: ${report.passed_intents}; failed: ${report.failed_intents}; not assessable: ${report.not_assessable_intents}.`,
  );
  console.log(`JSON report: ${files.jsonPath}`);
  console.log(`Markdown report: ${files.markdownPath}`);
}

void main().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : "An unexpected error occurred.";
  console.error(`Evaluation could not run: ${message}`);
  process.exitCode = 1;
});
