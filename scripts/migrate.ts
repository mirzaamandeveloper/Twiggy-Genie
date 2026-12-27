import { loadEnvConfig } from "@next/env";
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { migrate } from "drizzle-orm/neon-serverless/migrator";
import * as schema from "../db/schema";
import { getDatabaseUrl, type DatabaseTarget } from "../lib/server/env";
import { safeErrorSummary } from "../lib/server/errors";

loadEnvConfig(process.cwd(), true);

const target = process.argv[2];
if (target !== "development" && target !== "test") {
  throw new Error("Specify the explicit migration target: development or test");
}

async function runMigration(databaseTarget: DatabaseTarget): Promise<void> {
  const pool = new Pool({
    connectionString: getDatabaseUrl(databaseTarget),
    max: 1,
    connectionTimeoutMillis: 8_000,
  });

  try {
    await migrate(drizzle(pool, { schema }), {
      migrationsFolder: "./db/migrations",
    });
  } finally {
    await pool.end();
  }
}

runMigration(target)
  .then(() => {
    console.log(`Migrations applied successfully to ${target}.`);
  })
  .catch((error: unknown) => {
    console.error(`Migration failed for ${target}; details: ${safeErrorSummary(error)}.`);
    process.exitCode = 1;
  });
