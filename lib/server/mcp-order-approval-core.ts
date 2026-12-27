import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import { z } from "zod";
import {
  HIGH_VALUE_ORDER_THRESHOLD,
  ORDER_CONFIRMATION_LIFETIME_MS,
} from "../../services/commerce/orders";

const approvalStateSchema = z
  .object({
    version: z.literal(1),
    userId: z.string().uuid(),
    confirmationHash: z.string().regex(/^[a-f0-9]{64}$/),
    cartFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    total: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    expiresAt: z.number().int().positive(),
    roundExpiresAt: z.number().int().positive(),
    phase: z.enum(["ordinary", "high_value"]),
  })
  .strict();

const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const STATE_KEY_CONTEXT = "twiggy-genie:mcp-order-approval:v1";
export const MCP_ORDER_APPROVAL_TIMEOUT_MS = 30_000;

export type McpOrderApprovalPhase = "ordinary" | "high_value";

export interface McpOrderApprovalState {
  userId: string;
  confirmationHash: string;
  cartFingerprint: string;
  total: number;
  expiresAt: number;
  roundExpiresAt: number;
  phase: McpOrderApprovalPhase;
}

export class McpOrderApprovalConfigurationError extends Error {
  constructor() {
    super("AUTH_SECRET must contain at least 32 bytes for MCP order approval.");
    this.name = "McpOrderApprovalConfigurationError";
  }
}

export class InvalidMcpOrderApprovalStateError extends Error {
  constructor() {
    super("The MCP order approval state is invalid or expired.");
    this.name = "InvalidMcpOrderApprovalStateError";
  }
}

export class McpOrderApprovalTimeoutError extends Error {
  constructor() {
    super("The MCP order approval timed out.");
    this.name = "McpOrderApprovalTimeoutError";
  }
}

export async function withMcpOrderApprovalTimeout<T>(
  operation: () => Promise<T>,
  timeoutMs = MCP_ORDER_APPROVAL_TIMEOUT_MS,
): Promise<T> {
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    throw new McpOrderApprovalTimeoutError();
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new McpOrderApprovalTimeoutError()),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function getStateKey(): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new McpOrderApprovalConfigurationError();
  }
  return createHmac("sha256", secret).update(STATE_KEY_CONTEXT).digest();
}

export function sealMcpOrderApprovalState(
  state: McpOrderApprovalState,
  now = new Date(),
): string {
  const parsed = approvalStateSchema.parse({ version: 1, ...state });
  if (
    parsed.expiresAt <= now.getTime() ||
    parsed.expiresAt > now.getTime() + ORDER_CONFIRMATION_LIFETIME_MS ||
    parsed.roundExpiresAt <= now.getTime() ||
    parsed.roundExpiresAt > parsed.expiresAt ||
    parsed.roundExpiresAt > now.getTime() + MCP_ORDER_APPROVAL_TIMEOUT_MS ||
    (parsed.phase === "high_value" &&
      parsed.total <= HIGH_VALUE_ORDER_THRESHOLD)
  ) {
    throw new InvalidMcpOrderApprovalStateError();
  }

  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", getStateKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(parsed), "utf8"),
    cipher.final(),
  ]);
  return [
    iv.toString("base64url"),
    encrypted.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
  ].join(".");
}

export function openMcpOrderApprovalState(
  encoded: string,
  userId: string,
  confirmationHash: string,
  now = new Date(),
): McpOrderApprovalState {
  const key = getStateKey();
  if (encoded.length > 2_048) throw new InvalidMcpOrderApprovalStateError();

  try {
    const [encodedIv, encodedPayload, encodedTag, extra] = encoded.split(".");
    if (
      !encodedIv ||
      !encodedPayload ||
      !encodedTag ||
      extra !== undefined ||
      !/^[A-Za-z0-9_-]+$/.test(encodedIv) ||
      !/^[A-Za-z0-9_-]+$/.test(encodedPayload) ||
      !/^[A-Za-z0-9_-]+$/.test(encodedTag)
    ) {
      throw new InvalidMcpOrderApprovalStateError();
    }

    const iv = Buffer.from(encodedIv, "base64url");
    const encrypted = Buffer.from(encodedPayload, "base64url");
    const tag = Buffer.from(encodedTag, "base64url");
    if (iv.byteLength !== IV_LENGTH || tag.byteLength !== TAG_LENGTH) {
      throw new InvalidMcpOrderApprovalStateError();
    }

    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]).toString("utf8");
    const parsed = approvalStateSchema.safeParse(
      JSON.parse(plaintext) as unknown,
    );
    if (
      !parsed.success ||
      parsed.data.userId !== userId ||
      parsed.data.confirmationHash !== confirmationHash ||
      parsed.data.expiresAt <= now.getTime() ||
      parsed.data.expiresAt > now.getTime() + ORDER_CONFIRMATION_LIFETIME_MS ||
      parsed.data.roundExpiresAt <= now.getTime() ||
      parsed.data.roundExpiresAt > parsed.data.expiresAt ||
      parsed.data.roundExpiresAt > now.getTime() +
        MCP_ORDER_APPROVAL_TIMEOUT_MS ||
      (parsed.data.phase === "high_value" &&
        parsed.data.total <= HIGH_VALUE_ORDER_THRESHOLD)
    ) {
      throw new InvalidMcpOrderApprovalStateError();
    }
    return parsed.data;
  } catch (error) {
    if (error instanceof InvalidMcpOrderApprovalStateError) throw error;
    throw new InvalidMcpOrderApprovalStateError();
  }
}
