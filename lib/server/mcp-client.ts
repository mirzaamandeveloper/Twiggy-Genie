import "server-only";
import {
  Client,
  StreamableHTTPClientTransport,
  type FetchLike,
} from "@modelcontextprotocol/client";
import type { Database } from "../../db/client";
import { MCP_TOOL_NAMES } from "./mcp-tools";
import {
  createShortLivedMcpToken,
  revokeMcpToken,
} from "../../services/auth";

export const MCP_REQUEST_TIMEOUT_MS = 8_000;

export class McpBridgeConfigurationError extends Error {
  constructor() {
    super("The local MCP endpoint configuration is invalid.");
    this.name = "McpBridgeConfigurationError";
  }
}

export class McpToolSetMismatchError extends Error {
  constructor() {
    super("The MCP endpoint does not expose the expected tool set.");
    this.name = "McpToolSetMismatchError";
  }
}

export interface AuthenticatedMcpClient {
  client: Client;
  close: () => Promise<void>;
}

function getMcpEndpoint(): URL {
  const appUrl = process.env.APP_URL;
  if (!appUrl) throw new McpBridgeConfigurationError();

  try {
    const origin = new URL(appUrl);
    if (
      !["http:", "https:"].includes(origin.protocol) ||
      origin.username ||
      origin.password ||
      origin.pathname !== "/" ||
      origin.search ||
      origin.hash
    ) {
      throw new McpBridgeConfigurationError();
    }
    return new URL("/mcp", origin.origin);
  } catch {
    throw new McpBridgeConfigurationError();
  }
}

export function createTimedMcpFetch(
  fetcher: FetchLike = fetch,
  timeoutMs = MCP_REQUEST_TIMEOUT_MS,
): FetchLike {
  return (input, init) => {
    const signals = [AbortSignal.timeout(timeoutMs)];
    if (init?.signal) signals.push(init.signal);
    return fetcher(input, {
      ...init,
      redirect: "error",
      signal: AbortSignal.any(signals),
    });
  };
}

export async function createAuthenticatedMcpClient(
  userId: string,
  database: Database,
  requestSignal?: AbortSignal,
): Promise<AuthenticatedMcpClient> {
  const endpoint = getMcpEndpoint();
  const token = await createShortLivedMcpToken(userId, database);
  let client: Client | undefined;
  let closePromise: Promise<void> | undefined;

  const close = (): Promise<void> => {
    if (!closePromise) {
      closePromise = (async () => {
        let cleanupError: unknown;
        if (client) {
          try {
            await client.close();
          } catch (error) {
            cleanupError = error;
          }
        }
        try {
          await revokeMcpToken(userId, token, database);
        } catch (error) {
          cleanupError ??= error;
        }
        if (cleanupError) throw cleanupError;
      })();
    }
    return closePromise;
  };

  try {
    const transport = new StreamableHTTPClientTransport(endpoint, {
      authProvider: { token: async () => token },
      requestInit: {
        headers: { Origin: endpoint.origin },
        redirect: "error",
        ...(requestSignal ? { signal: requestSignal } : {}),
      },
      fetch: createTimedMcpFetch(),
    });
    client = new Client(
      { name: "twiggy-genie-gemini-bridge", version: "1.0.0" },
      { versionNegotiation: { mode: "auto" } },
    );
    await client.connect(transport);

    const listedTools = await client.listTools();
    const expectedNames = [...MCP_TOOL_NAMES].sort();
    const actualNames = listedTools.tools.map(({ name }) => name).sort();
    if (
      actualNames.length !== expectedNames.length ||
      new Set(actualNames).size !== expectedNames.length ||
      expectedNames.some((name, index) => actualNames[index] !== name)
    ) {
      throw new McpToolSetMismatchError();
    }

    return {
      client,
      close,
    };
  } catch (error) {
    try {
      await close();
    } catch {
      console.error("MCP client cleanup failed.");
    }
    throw error;
  }
}
