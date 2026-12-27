import { loadEnvConfig } from "@next/env";
import { getDb, closeDatabasePool } from "../db/client";
import { getOrderSimulatorSpeed } from "../lib/server/commerce-config";
import { type DatabaseTarget } from "../lib/server/env";
import { safeErrorSummary } from "../lib/server/errors";
import { advanceOrderStatuses } from "../services/commerce/orders";

loadEnvConfig(process.cwd(), true);

function parseTarget(value: string | undefined): DatabaseTarget {
  if (value === "development" || value === "test") return value;
  throw new Error("Specify the explicit simulator target: development or test");
}

async function main(): Promise<void> {
  const target = parseTarget(process.argv[2]);
  try {
    const transitions = await advanceOrderStatuses(
      getDb(target),
      new Date(),
      getOrderSimulatorSpeed(),
    );
    console.log(`Order simulator recorded ${transitions} status transition(s) for ${target}.`);
  } catch (error) {
    console.error(
      `Order simulation failed for ${target}: ${safeErrorSummary(error)}.`,
    );
    process.exitCode = 1;
  } finally {
    await closeDatabasePool(target);
  }
}

void main();
