import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { loadEnvConfig } from "@next/env";
import {
  configureTestServerEnvironment,
  defaultDatabaseTarget,
  getDatabaseUrl,
  TEST_SERVER_APP_URL,
} from "../lib/server/env";

Reflect.set(process.env, "NODE_ENV", "development");
loadEnvConfig(process.cwd(), true, console, true);
configureTestServerEnvironment(process.env);

const target = defaultDatabaseTarget();
if (target !== "test") {
  throw new Error("The test development server requires the test database target.");
}
void getDatabaseUrl(target);

const nextCli = resolve(process.cwd(), "node_modules", "next", "dist", "bin", "next");
console.log("Starting Twiggy Genie on http://127.0.0.1:3000 with the test database target.");

const nextProcess = spawn(
  process.execPath,
  [nextCli, "dev", "--hostname", "127.0.0.1", "--port", "3000"],
  {
    cwd: process.cwd(),
    env: {
      ...process.env,
      TWIGGY_DATABASE_TARGET: "test",
      APP_URL: TEST_SERVER_APP_URL,
    },
    stdio: "inherit",
  },
);

nextProcess.on("error", (error: Error) => {
  console.error(`Unable to start the test-database server: ${error.message}`);
  process.exitCode = 1;
});

nextProcess.on("exit", (code: number | null, signal: NodeJS.Signals | null) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
