import { randomUUID } from "node:crypto";
import {
  DEFAULT_MAX_REQUEST_BODY_SIZE,
  SUPPORTED_PROTOCOL_VERSIONS,
  WebStandardStreamableHTTPServerTransport,
  createMcpHandler,
  isInitializeRequest,
  isJsonContentType,
  isLegacyRequest,
  readRequestBody,
  type AuthInfo,
  type McpServerFactory,
} from "@modelcontextprotocol/server";
import {
  MCP_ORDER_APPROVAL_TIMEOUT_MS,
} from "../../lib/server/mcp-order-approval-core";
import {
  mcpOptionsResponse,
  validateMcpRequest,
  withMcpCors,
  type McpSecurityConfig,
} from "../../lib/server/mcp-security";
import { safeErrorSummary } from "../../lib/server/errors";
import {
  DEFAULT_MCP_SESSION_IDLE_TIMEOUT_MS,
  DEFAULT_MCP_SESSION_MAX_COUNT,
} from "./config";

const SESSION_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SESSION_CAPACITY_RETRY_MS = 5_000;

type SessionServer = Awaited<ReturnType<McpServerFactory>>;

interface LegacySession {
  id?: string;
  userId: string;
  protocolVersion: string;
  transport: WebStandardStreamableHTTPServerTransport;
  server?: SessionServer;
  activeOperations: number;
  lastActivityAt: number;
  closing: boolean;
  disposed: boolean;
  reservationHeld: boolean;
  disposePromise?: Promise<void>;
}

export interface McpSessionServiceOptions {
  security: McpSecurityConfig;
  authenticate: (request: Request) => Promise<AuthInfo | Response>;
  serverFactory: McpServerFactory;
  maxSessions?: number;
  idleTimeoutMs?: number;
  now?: () => number;
}

function serviceError(
  status: number,
  code: string,
  message: string,
  headers?: HeadersInit,
): Response {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Cache-Control", "no-store");
  return Response.json(
    { error: { code, message } },
    { status, headers: responseHeaders },
  );
}

function validateOptions(
  maxSessions: number,
  idleTimeoutMs: number,
): void {
  if (
    !Number.isSafeInteger(maxSessions) ||
    maxSessions < 1 ||
    maxSessions > 10_000
  ) {
    throw new Error("The MCP session maximum must be between 1 and 10,000.");
  }
  if (
    !Number.isSafeInteger(idleTimeoutMs) ||
    idleTimeoutMs < 1_000 ||
    idleTimeoutMs > 24 * 60 * 60 * 1_000
  ) {
    throw new Error("The MCP session idle timeout must be between one second and 24 hours.");
  }
}

function responseWithBody(
  response: Response,
  onComplete: () => void,
): Response {
  if (!response.body) {
    onComplete();
    return response;
  }

  const reader = response.body.getReader();
  let completed = false;
  const release = () => {
    if (completed) return;
    completed = true;
    onComplete();
  };
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const result = await reader.read();
        if (result.done) {
          controller.close();
          release();
          return;
        }
        controller.enqueue(result.value);
      } catch (error) {
        controller.error(error);
        release();
      }
    },
    async cancel(reason) {
      try {
        await reader.cancel(reason);
      } finally {
        release();
      }
    },
  });

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

export class McpSessionService {
  private readonly sessions = new Map<string, LegacySession>();
  private readonly modernHandler;
  private readonly maxSessions: number;
  private readonly idleTimeoutMs: number;
  private readonly now: () => number;
  private readonly cleanupTimer: ReturnType<typeof setInterval>;
  private readonly idleWaiters = new Set<() => void>();
  private pendingInitializations = 0;
  private shuttingDown = false;
  private closePromise?: Promise<void>;

  constructor(private readonly options: McpSessionServiceOptions) {
    this.maxSessions = options.maxSessions ?? DEFAULT_MCP_SESSION_MAX_COUNT;
    this.idleTimeoutMs =
      options.idleTimeoutMs ?? DEFAULT_MCP_SESSION_IDLE_TIMEOUT_MS;
    this.now = options.now ?? Date.now;
    validateOptions(this.maxSessions, this.idleTimeoutMs);

    this.modernHandler = createMcpHandler(options.serverFactory, {
      legacy: "reject",
    });
    const cleanupInterval = Math.min(this.idleTimeoutMs, 60_000);
    this.cleanupTimer = setInterval(() => {
      void this.sweepIdleSessions().catch((error: unknown) => {
        console.error(
          `MCP session cleanup failed (${safeErrorSummary(error)}).`,
        );
      });
    }, cleanupInterval);
    this.cleanupTimer.unref();
  }

  get sessionCount(): number {
    return this.sessions.size;
  }

  async handle(request: Request): Promise<Response> {
    if (request.method === "OPTIONS") {
      return this.withCors(
        request,
        mcpOptionsResponse(request, this.options.security),
      );
    }

    const rejection = validateMcpRequest(request, this.options.security);
    if (rejection) return this.withCors(request, rejection);

    let authInfo: AuthInfo | Response;
    try {
      authInfo = await this.options.authenticate(request);
    } catch (error) {
      console.error(`MCP authentication failed (${safeErrorSummary(error)}).`);
      return this.withCors(
        request,
        serviceError(
          503,
          "MCP_AUTHENTICATION_UNAVAILABLE",
          "MCP authentication is temporarily unavailable.",
        ),
      );
    }
    if (authInfo instanceof Response) {
      return this.withCors(request, authInfo);
    }
    if (this.shuttingDown) {
      return this.withCors(
        request,
        serviceError(503, "MCP_SERVICE_SHUTTING_DOWN", "The MCP service is shutting down."),
      );
    }

    let legacy: boolean;
    let parsedBody: unknown;
    let hasParsedBody = false;
    if (request.method === "POST") {
      if (!isJsonContentType(request.headers.get("content-type"))) {
        return this.withCors(
          request,
          serviceError(415, "UNSUPPORTED_MEDIA_TYPE", "MCP POST requests must use application/json."),
        );
      }
      try {
        const body = await readRequestBody(
          request.clone(),
          DEFAULT_MAX_REQUEST_BODY_SIZE,
        );
        if (body.tooLarge) {
          return this.withCors(
            request,
            serviceError(413, "REQUEST_TOO_LARGE", "The MCP request body is too large."),
          );
        }
        try {
          parsedBody = JSON.parse(body.text) as unknown;
          hasParsedBody = true;
        } catch {
          hasParsedBody = false;
        }
      } catch (error) {
        console.warn(`MCP request body could not be read (${safeErrorSummary(error)}).`);
        return this.withCors(
          request,
          serviceError(400, "INVALID_REQUEST_BODY", "The MCP request body could not be read."),
        );
      }
    }

    try {
      legacy = await isLegacyRequest(
        request,
        hasParsedBody ? parsedBody : undefined,
        { maxRequestBodySize: DEFAULT_MAX_REQUEST_BODY_SIZE },
      );
    } catch (error) {
      console.warn(`MCP protocol classification failed (${safeErrorSummary(error)}).`);
      return this.withCors(
        request,
        serviceError(400, "INVALID_MCP_REQUEST", "The MCP request is invalid."),
      );
    }

    const suppliedSessionId = request.headers.get("mcp-session-id");
    if (suppliedSessionId !== null) {
      return this.handleSessionRequest(
        request,
        authInfo,
        suppliedSessionId,
        legacy,
      );
    }

    if (legacy) {
      if (request.method !== "POST" || !hasParsedBody) {
        return this.withCors(
          request,
          serviceError(
            400,
            "MCP_SESSION_REQUIRED",
            "A legacy MCP session must be initialized before sending requests.",
          ),
        );
      }
      return this.initializeLegacySession(request, authInfo, parsedBody);
    }

    return this.withCors(
      request,
      await this.modernHandler.fetch(request, { authInfo }),
    );
  }

  async sweepIdleSessions(): Promise<void> {
    const cutoff = this.now() - this.idleTimeoutMs;
    const expired = [...this.sessions.values()].filter(
      (session) =>
        session.activeOperations === 0 &&
        !session.closing &&
        session.lastActivityAt <= cutoff,
    );
    await Promise.all(expired.map((session) => this.disposeSession(session)));
  }

  close(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    this.shuttingDown = true;
    clearInterval(this.cleanupTimer);
    this.closePromise = (async () => {
      await this.modernHandler.close();
      if (this.hasOutstandingWork()) {
        await this.waitForActiveOperations(
          MCP_ORDER_APPROVAL_TIMEOUT_MS + 5_000,
        );
      }
      await Promise.all(
        [...this.sessions.values()].map((session) =>
          this.disposeSession(session),
        ),
      );
    })();
    return this.closePromise;
  }

  private async handleSessionRequest(
    request: Request,
    authInfo: AuthInfo,
    sessionId: string,
    isLegacy: boolean,
  ): Promise<Response> {
    if (!SESSION_ID_PATTERN.test(sessionId)) {
      return this.withCors(
        request,
        serviceError(404, "MCP_SESSION_NOT_FOUND", "The MCP session was not found."),
      );
    }
    await this.sweepIdleSessions();
    const session = this.sessions.get(sessionId);
    if (!session || session.disposed) {
      return this.withCors(
        request,
        serviceError(404, "MCP_SESSION_NOT_FOUND", "The MCP session was not found."),
      );
    }
    if (authInfo.clientId !== session.userId) {
      return this.withCors(
        request,
        serviceError(403, "MCP_SESSION_USER_MISMATCH", "The MCP session belongs to a different authenticated user."),
      );
    }
    if (
      !isLegacy ||
      request.headers.get("mcp-protocol-version") !== session.protocolVersion
    ) {
      return this.withCors(
        request,
        serviceError(400, "MCP_SESSION_PROTOCOL_MISMATCH", "The request does not match the initialized MCP session protocol."),
      );
    }
    if (session.closing) {
      return this.withCors(
        request,
        serviceError(409, "MCP_SESSION_CLOSING", "The MCP session is closing."),
      );
    }
    if (request.method === "DELETE" && session.activeOperations > 0) {
      return this.withCors(
        request,
        serviceError(409, "MCP_SESSION_BUSY", "The MCP session has an active operation."),
      );
    }

    const isPost = request.method === "POST";
    const isDelete = request.method === "DELETE";
    if (isDelete) session.closing = true;
    if (isPost) session.activeOperations += 1;

    let response: Response;
    try {
      response = await session.transport.handleRequest(request, { authInfo });
    } catch (error) {
      if (isPost) this.finishOperation(session);
      if (isDelete && !session.disposed) session.closing = false;
      console.error(`MCP session request failed (${safeErrorSummary(error)}).`);
      return this.withCors(
        request,
        serviceError(500, "MCP_REQUEST_FAILED", "The MCP request could not be completed."),
      );
    }

    session.lastActivityAt = this.now();
    if (isDelete) {
      if (response.status === 200) {
        await this.disposeSession(session);
      } else if (!session.disposed) {
        session.closing = false;
      }
      return this.withCors(request, response);
    }
    if (isPost) {
      response = responseWithBody(response, () => this.finishOperation(session));
    }
    return this.withCors(request, response);
  }

  private async initializeLegacySession(
    request: Request,
    authInfo: AuthInfo,
    body: unknown,
  ): Promise<Response> {
    if (!isInitializeRequest(body)) {
      return this.withCors(
        request,
        serviceError(400, "INVALID_MCP_INITIALIZATION", "A valid legacy initialize request is required."),
      );
    }
    const protocolVersion = body.params.protocolVersion;
    if (!SUPPORTED_PROTOCOL_VERSIONS.includes(protocolVersion)) {
      return this.withCors(
        request,
        serviceError(400, "UNSUPPORTED_MCP_PROTOCOL", "The requested MCP protocol version is not supported."),
      );
    }
    await this.sweepIdleSessions();
    if (this.shuttingDown) {
      return this.withCors(
        request,
        serviceError(503, "MCP_SERVICE_SHUTTING_DOWN", "The MCP service is shutting down."),
      );
    }
    if (this.sessions.size + this.pendingInitializations >= this.maxSessions) {
      return this.withCors(
        request,
        serviceError(
          503,
          "MCP_SESSION_CAPACITY_REACHED",
          "The MCP service has reached its session limit.",
          { "Retry-After": String(Math.ceil(SESSION_CAPACITY_RETRY_MS / 1_000)) },
        ),
      );
    }

    this.pendingInitializations += 1;
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (sessionId) => {
        if (
          !SESSION_ID_PATTERN.test(sessionId) ||
          this.sessions.has(sessionId) ||
          session.disposed
        ) {
          throw new Error("The SDK generated an invalid or duplicate MCP session ID.");
        }
        session.id = sessionId;
        session.lastActivityAt = this.now();
        this.sessions.set(sessionId, session);
        this.releaseInitializationReservation(session);
      },
      onsessionclosed: (sessionId) => {
        if (session.id === sessionId && this.sessions.get(sessionId) === session) {
          this.sessions.delete(sessionId);
          session.closing = true;
        }
      },
    });
    const session: LegacySession = {
      userId: authInfo.clientId,
      protocolVersion,
      transport,
      activeOperations: 1,
      lastActivityAt: this.now(),
      closing: false,
      disposed: false,
      reservationHeld: true,
    };

    try {
      session.server = await this.options.serverFactory({
        era: "legacy",
        authInfo,
      });
      if (this.shuttingDown) {
        this.releaseInitializationReservation(session);
        session.activeOperations = 0;
        await this.disposeSession(session);
        return this.withCors(
          request,
          serviceError(503, "MCP_SERVICE_SHUTTING_DOWN", "The MCP service is shutting down."),
        );
      }
      await session.server.connect(session.transport);
      if (this.shuttingDown) {
        this.releaseInitializationReservation(session);
        session.activeOperations = 0;
        await this.disposeSession(session);
        return this.withCors(
          request,
          serviceError(503, "MCP_SERVICE_SHUTTING_DOWN", "The MCP service is shutting down."),
        );
      }
      let response = await session.transport.handleRequest(request, {
        authInfo,
      });
      if (!session.id) {
        this.releaseInitializationReservation(session);
        session.activeOperations = 0;
        await this.disposeSession(session);
        return this.withCors(request, response);
      }
      response = responseWithBody(response, () => this.finishOperation(session));
      return this.withCors(request, response);
    } catch (error) {
      this.releaseInitializationReservation(session);
      session.activeOperations = 0;
      await this.disposeSession(session);
      console.error(`MCP session initialization failed (${safeErrorSummary(error)}).`);
      return this.withCors(
        request,
        serviceError(500, "MCP_SESSION_INITIALIZATION_FAILED", "The MCP session could not be initialized."),
      );
    }
  }

  private releaseInitializationReservation(session: LegacySession): void {
    if (!session.reservationHeld) return;
    session.reservationHeld = false;
    this.pendingInitializations -= 1;
    this.notifyIdleWaiters();
  }

  private finishOperation(session: LegacySession): void {
    if (session.activeOperations > 0) session.activeOperations -= 1;
    session.lastActivityAt = this.now();
    this.notifyIdleWaiters();
  }

  private notifyIdleWaiters(): void {
    for (const resolve of this.idleWaiters) resolve();
  }

  private hasOutstandingWork(): boolean {
    return (
      this.pendingInitializations > 0 ||
      [...this.sessions.values()].some(
        (session) => session.activeOperations > 0,
      )
    );
  }

  private waitForActiveOperations(timeoutMs: number): Promise<void> {
    if (!this.hasOutstandingWork()) return Promise.resolve();

    return new Promise((resolve) => {
      let completed = false;
      const finish = () => {
        if (completed || this.hasOutstandingWork()) return;
        completed = true;
        clearTimeout(timeout);
        this.idleWaiters.delete(finish);
        resolve();
      };
      const timeout = setTimeout(() => {
        if (completed) return;
        completed = true;
        this.idleWaiters.delete(finish);
        resolve();
      }, timeoutMs);
      this.idleWaiters.add(finish);
    });
  }

  private async disposeSession(session: LegacySession): Promise<void> {
    if (session.disposePromise) return session.disposePromise;
    session.closing = true;
    session.disposed = true;
    if (session.id && this.sessions.get(session.id) === session) {
      this.sessions.delete(session.id);
    }
    this.releaseInitializationReservation(session);
    session.disposePromise = (async () => {
      try {
        if (session.server) {
          await session.server.close();
        } else {
          await session.transport.close();
        }
      } catch (error) {
        console.error(`MCP session cleanup failed (${safeErrorSummary(error)}).`);
      }
    })();
    return session.disposePromise;
  }

  private withCors(request: Request, response: Response): Response {
    return withMcpCors(request, response, this.options.security);
  }
}
