import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { Readable } from "node:stream";
import { requireTwiggyMcpBearer } from "../../lib/server/mcp-auth";
import { safeErrorSummary } from "../../lib/server/errors";
import { createTwiggyMcpServer } from "../../lib/server/mcp-tools";
import { getMcpServiceConfig } from "./config";
import { handleStandaloneHttpRequest } from "./http-router";
import { McpSessionService } from "./session-manager";

const BIND_ADDRESS = "0.0.0.0";
const DEFAULT_PORT = 3001;

function getPort(value: string | undefined): number {
  if (value === undefined) return DEFAULT_PORT;
  if (!/^\d+$/.test(value)) throw new Error("PORT must be a whole number.");
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("PORT must be between 1 and 65535.");
  }
  return port;
}

function toWebHeaders(request: IncomingMessage): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const entry of value) headers.append(name, entry);
    } else {
      headers.set(name, value);
    }
  }
  return headers;
}

function toWebRequest(
  incoming: IncomingMessage,
  controller: AbortController,
): Request {
  const host = incoming.headers.host ?? "localhost";
  const path = incoming.url ?? "/";
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new Error("Only origin-form request targets are accepted.");
  }
  const url = new URL(path, `http://${host}`);
  const method = incoming.method ?? "GET";
  const init: RequestInit & { duplex?: "half" } = {
    method,
    headers: toWebHeaders(incoming),
    signal: controller.signal,
  };
  if (method !== "GET" && method !== "HEAD") {
    init.body = Readable.toWeb(incoming) as ReadableStream<Uint8Array>;
    init.duplex = "half";
  }
  return new Request(url, init);
}

async function writeWebResponse(
  response: Response,
  outgoing: ServerResponse,
): Promise<void> {
  outgoing.statusCode = response.status;
  response.headers.forEach((value, name) => outgoing.setHeader(name, value));

  if (!response.body) {
    outgoing.end();
    return;
  }

  const reader = response.body.getReader();
  try {
    while (!outgoing.destroyed) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!outgoing.write(value)) {
        const controller = new AbortController();
        await Promise.race([
          once(outgoing, "drain", { signal: controller.signal }).then(
            () => undefined,
          ),
          once(outgoing, "close", { signal: controller.signal }).then(
            () => undefined,
          ),
        ]).finally(() => controller.abort());
      }
    }
    if (!outgoing.destroyed) outgoing.end();
  } catch (error) {
    if (!outgoing.destroyed) {
      console.error(`MCP response stream failed (${safeErrorSummary(error)}).`);
      outgoing.destroy();
    }
  } finally {
    reader.releaseLock();
  }
}

function drainIncompleteRequest(incoming: IncomingMessage): void {
  if (!incoming.complete) incoming.resume();
}

async function main(): Promise<void> {
  const config = getMcpServiceConfig();
  const port = getPort(process.env.PORT);
  const service = new McpSessionService({
    security: config.security,
    authenticate: requireTwiggyMcpBearer,
    serverFactory: createTwiggyMcpServer,
    maxSessions: config.maxSessions,
    idleTimeoutMs: config.idleTimeoutMs,
  });

  const httpServer = createServer((incoming, outgoing) => {
    const controller = new AbortController();
    incoming.once("aborted", () => controller.abort());
    outgoing.once("close", () => {
      if (!outgoing.writableEnded) controller.abort();
    });

    let request: Request;
    try {
      request = toWebRequest(incoming, controller);
    } catch {
      drainIncompleteRequest(incoming);
      outgoing.writeHead(400, { "Cache-Control": "no-store" });
      outgoing.end();
      return;
    }

    void handleStandaloneHttpRequest(request, service)
      .then((response) => {
        drainIncompleteRequest(incoming);
        return writeWebResponse(response, outgoing);
      })
      .catch((error: unknown) => {
        drainIncompleteRequest(incoming);
        console.error(`MCP HTTP adapter failed (${safeErrorSummary(error)}).`);
        if (!outgoing.destroyed) {
          outgoing.writeHead(500, { "Cache-Control": "no-store" });
          outgoing.end();
        }
      });
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    httpServer.once("error", onError);
    httpServer.listen(port, BIND_ADDRESS, () => {
      httpServer.off("error", onError);
      resolve();
    });
  });

  console.info(`Twiggy Genie MCP service listening on ${BIND_ADDRESS}:${port}/mcp.`);

  let stopping: Promise<void> | undefined;
  const stop = () => {
    if (stopping) return stopping;
    stopping = (async () => {
      await service.close();
      await new Promise<void>((resolve, reject) => {
        httpServer.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    })();
    return stopping;
  };
  const handleSignal = (signal: NodeJS.Signals) => {
    void stop().catch((error: unknown) => {
      console.error(
        `MCP service shutdown after ${signal} failed (${safeErrorSummary(error)}).`,
      );
      process.exitCode = 1;
    });
  };
  process.once("SIGINT", handleSignal);
  process.once("SIGTERM", handleSignal);

  httpServer.on("error", (error) => {
    console.error(`MCP HTTP server failed (${safeErrorSummary(error)}).`);
    process.exitCode = 1;
  });
}

void main().catch((error: unknown) => {
  console.error(`MCP service startup failed (${safeErrorSummary(error)}).`);
  process.exitCode = 1;
});
