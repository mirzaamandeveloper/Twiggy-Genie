import { z } from "zod";

export type DatabaseTarget = "development" | "test";

export const TEST_SERVER_APP_URL = "http://127.0.0.1:3000";

export function configureTestServerEnvironment(
  environment: NodeJS.ProcessEnv,
): void {
  environment.TWIGGY_DATABASE_TARGET = "test";
  environment.APP_URL = TEST_SERVER_APP_URL;
}

const secureDatabaseUrl = z
  .string()
  .min(1)
  .superRefine((value, context) => {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      context.addIssue({
        code: "custom",
        message: "Invalid PostgreSQL connection URL",
      });
      return;
    }

    const sslModes = url.searchParams.getAll("sslmode");
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      !url.hostname ||
      sslModes.length !== 1 ||
      !["require", "verify-ca", "verify-full"].includes(
        sslModes[0]?.toLowerCase() ?? "",
      )
    ) {
      context.addIssue({
        code: "custom",
        message: "A PostgreSQL URL with SSL enabled is required",
      });
    }
  });

export function getDatabaseUrl(target: DatabaseTarget): string {
  const key = target === "test" ? "TEST_DATABASE_URL" : "DATABASE_URL";
  const result = secureDatabaseUrl.safeParse(process.env[key]);

  if (!result.success) {
    throw new Error(`${key} must be a valid PostgreSQL URL with SSL enabled`);
  }

  return result.data;
}

export function defaultDatabaseTarget(): DatabaseTarget {
  const explicitTarget = process.env.TWIGGY_DATABASE_TARGET;
  if (explicitTarget !== undefined) {
    if (explicitTarget === "development" || explicitTarget === "test") {
      return explicitTarget;
    }
    throw new Error(
      "TWIGGY_DATABASE_TARGET must be either development or test",
    );
  }

  return process.env.NODE_ENV === "test" ? "test" : "development";
}
