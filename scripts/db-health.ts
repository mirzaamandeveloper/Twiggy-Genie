import { loadEnvConfig } from "@next/env";
import { Pool } from "@neondatabase/serverless";
import { getDatabaseUrl, type DatabaseTarget } from "../lib/server/env";
import { safeErrorSummary } from "../lib/server/errors";

loadEnvConfig(process.cwd(), true);

const target = process.argv[2];
if (target !== "development" && target !== "test") {
  throw new Error("Specify the explicit health-check target: development or test");
}

async function checkDatabase(databaseTarget: DatabaseTarget): Promise<void> {
  const pool = new Pool({
    connectionString: getDatabaseUrl(databaseTarget),
    max: 1,
    connectionTimeoutMillis: 8_000,
  });

  try {
    const result = await pool.query("SELECT 1 AS ok");
    if (result.rows[0]?.ok !== 1) {
      throw new Error("Health query returned an unexpected result");
    }
  } finally {
    await pool.end();
  }
}

checkDatabase(target)
  .then(() => {
    console.log(`${target} database health check passed.`);
  })
  .catch((error: unknown) => {
    console.error(
      `${target} database health check failed: ${safeErrorSummary(error)}.`,
    );
    process.exitCode = 1;
  });
