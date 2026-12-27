import { Pool } from "@neondatabase/serverless";
import { drizzle, type NeonDatabase } from "drizzle-orm/neon-serverless";
import * as schema from "./schema";
import {
  defaultDatabaseTarget,
  getDatabaseUrl,
  type DatabaseTarget,
} from "../lib/server/env";

interface DatabaseCache {
  pools: Map<DatabaseTarget, Pool>;
  databases: Map<DatabaseTarget, NeonDatabase<typeof schema>>;
}

const cacheKey = "__twiggyDatabaseCache";
const globalWithDatabase = globalThis as typeof globalThis & {
  [cacheKey]?: DatabaseCache;
};
const cache =
  globalWithDatabase[cacheKey] ??
  (globalWithDatabase[cacheKey] = {
    pools: new Map(),
    databases: new Map(),
  });

export function getPool(target: DatabaseTarget = defaultDatabaseTarget()): Pool {
  const existing = cache.pools.get(target);
  if (existing) return existing;

  const pool = new Pool({
    connectionString: getDatabaseUrl(target),
    max: 5,
    connectionTimeoutMillis: 8_000,
    idleTimeoutMillis: 20_000,
  });
  cache.pools.set(target, pool);
  return pool;
}

export function getDb(
  target: DatabaseTarget = defaultDatabaseTarget(),
): Database {
  const existing = cache.databases.get(target);
  if (existing) return existing;

  const database = drizzle(getPool(target), { schema });
  cache.databases.set(target, database);
  return database;
}

export async function closeDatabasePool(
  target: DatabaseTarget = defaultDatabaseTarget(),
): Promise<void> {
  const pool = cache.pools.get(target);
  if (!pool) return;
  await pool.end();
  cache.pools.delete(target);
  cache.databases.delete(target);
}

export type Database = NeonDatabase<typeof schema>;
export type DatabaseTransaction = Parameters<
  Parameters<Database["transaction"]>[0]
>[0];
