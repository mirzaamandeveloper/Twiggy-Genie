import { afterEach, describe, expect, it } from "vitest";
import {
  configureTestServerEnvironment,
  defaultDatabaseTarget,
  getDatabaseUrl,
  TEST_SERVER_APP_URL,
} from "../../lib/server/env";

const originalDatabaseUrl = process.env.DATABASE_URL;
const originalTestDatabaseUrl = process.env.TEST_DATABASE_URL;
const originalDatabaseTarget = process.env.TWIGGY_DATABASE_TARGET;
const originalNodeEnv = process.env.NODE_ENV;
const originalAppUrl = process.env.APP_URL;

afterEach(() => {
  if (originalDatabaseUrl === undefined) {
    delete process.env.DATABASE_URL;
  } else {
    process.env.DATABASE_URL = originalDatabaseUrl;
  }
  if (originalTestDatabaseUrl === undefined) {
    delete process.env.TEST_DATABASE_URL;
  } else {
    process.env.TEST_DATABASE_URL = originalTestDatabaseUrl;
  }
  if (originalDatabaseTarget === undefined) {
    delete process.env.TWIGGY_DATABASE_TARGET;
  } else {
    process.env.TWIGGY_DATABASE_TARGET = originalDatabaseTarget;
  }
  if (originalNodeEnv === undefined) {
    Reflect.deleteProperty(process.env, "NODE_ENV");
  } else {
    Reflect.set(process.env, "NODE_ENV", originalNodeEnv);
  }
  if (originalAppUrl === undefined) {
    delete process.env.APP_URL;
  } else {
    process.env.APP_URL = originalAppUrl;
  }
});

describe("server environment validation", () => {
  it("configures the test launcher with the loopback app origin", () => {
    process.env.APP_URL = "http://localhost:3000";
    configureTestServerEnvironment(process.env);

    expect(process.env.TWIGGY_DATABASE_TARGET).toBe("test");
    expect(process.env.APP_URL).toBe(TEST_SERVER_APP_URL);
  });
  it("accepts an SSL-enabled PostgreSQL URL", () => {
    process.env.DATABASE_URL =
      "postgresql://safe-user:throwaway-password@db.example.invalid/app?sslmode=require";
    Reflect.set(process.env, "NODE_ENV", "development");
    delete process.env.TWIGGY_DATABASE_TARGET;

    expect(getDatabaseUrl("development")).toBe(process.env.DATABASE_URL);
  });

  it("uses DATABASE_URL for normal development startup", () => {
    const developmentUrl =
      "postgresql://dev-user:dev-password@dev.example.invalid/app?sslmode=require";
    process.env.DATABASE_URL = developmentUrl;
    process.env.TEST_DATABASE_URL =
      "postgresql://test-user:test-password@test.example.invalid/app?sslmode=require";
    Reflect.set(process.env, "NODE_ENV", "development");
    delete process.env.TWIGGY_DATABASE_TARGET;

    const target = defaultDatabaseTarget();

    expect(target).toBe("development");
    expect(getDatabaseUrl(target)).toBe(developmentUrl);
  });

  it("uses TEST_DATABASE_URL when the explicit test target overrides NODE_ENV", () => {
    const testUrl =
      "postgresql://test-user:test-password@test.example.invalid/app?sslmode=require";
    process.env.DATABASE_URL =
      "postgresql://dev-user:dev-password@dev.example.invalid/app?sslmode=require";
    process.env.TEST_DATABASE_URL = testUrl;
    Reflect.set(process.env, "NODE_ENV", "development");
    process.env.TWIGGY_DATABASE_TARGET = "test";

    const target = defaultDatabaseTarget();

    expect(target).toBe("test");
    expect(getDatabaseUrl(target)).toBe(testUrl);
  });

  it("fails test-target startup validation when TEST_DATABASE_URL is missing", () => {
    process.env.DATABASE_URL =
      "postgresql://dev-user:dev-password@dev.example.invalid/app?sslmode=require";
    delete process.env.TEST_DATABASE_URL;
    Reflect.set(process.env, "NODE_ENV", "development");
    process.env.TWIGGY_DATABASE_TARGET = "test";

    expect(() => getDatabaseUrl(defaultDatabaseTarget())).toThrow(
      "TEST_DATABASE_URL",
    );
  });

  it("fails test-target startup validation when TEST_DATABASE_URL is invalid", () => {
    const invalidTestUrl =
      "postgresql://test-user:test-password@test.example.invalid/app?sslmode=disable";
    process.env.DATABASE_URL =
      "postgresql://dev-user:dev-password@dev.example.invalid/app?sslmode=require";
    process.env.TEST_DATABASE_URL = invalidTestUrl;
    Reflect.set(process.env, "NODE_ENV", "development");
    process.env.TWIGGY_DATABASE_TARGET = "test";

    let error: unknown;
    try {
      getDatabaseUrl(defaultDatabaseTarget());
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("TEST_DATABASE_URL");
    expect((error as Error).message).not.toContain(invalidTestUrl);
  });

  it("rejects an invalid explicit database target", () => {
    Reflect.set(process.env, "NODE_ENV", "development");
    process.env.TWIGGY_DATABASE_TARGET = "staging";

    expect(() => defaultDatabaseTarget()).toThrow("TWIGGY_DATABASE_TARGET");
  });

  it("rejects URLs that omit or weaken SSL without including the value in the error", () => {
    const unsafeUrl =
      "postgresql://safe-user:throwaway-password@db.example.invalid/app?sslmode=disable";
    process.env.DATABASE_URL = unsafeUrl;

    let error: unknown;
    try {
      getDatabaseUrl("development");
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain(unsafeUrl);
    expect((error as Error).message).toContain("DATABASE_URL");
  });

  it("does not fall back from the test target to the development URL", () => {
    process.env.TWIGGY_DATABASE_TARGET = "test";
    process.env.DATABASE_URL =
      "postgresql://safe-user:throwaway-password@db.example.invalid/app?sslmode=require";
    delete process.env.TEST_DATABASE_URL;

    expect(() => getDatabaseUrl("test")).toThrow("TEST_DATABASE_URL");
  });
});
