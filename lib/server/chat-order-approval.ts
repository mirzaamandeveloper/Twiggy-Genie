import "server-only";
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

const approvalPayloadSchema = z
  .object({
    version: z.literal(1),
    userId: z.string().uuid(),
    confirmationId: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    expiresAt: z.number().int().positive(),
    step: z.enum(["ordinary", "high_value"]).optional(),
    total: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
  })
  .strict()
  .superRefine((payload, context) => {
    if (
      payload.step === "high_value" &&
      (payload.total === undefined ||
        payload.total <= HIGH_VALUE_ORDER_THRESHOLD)
    ) {
      context.addIssue({
        code: "custom",
        path: ["total"],
        message: "A high-value approval must bind an amount above the threshold.",
      });
    }
    if (payload.step !== "high_value" && payload.total !== undefined) {
      context.addIssue({
        code: "custom",
        path: ["total"],
        message: "An ordinary approval cannot include a high-value amount.",
      });
    }
  });

const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const APPROVAL_KEY_CONTEXT = "twiggy-genie:chat-order-approval:v1";

export class ChatOrderApprovalConfigurationError extends Error {
  constructor() {
    super("AUTH_SECRET must contain at least 32 bytes for order approval.");
    this.name = "ChatOrderApprovalConfigurationError";
  }
}

export class InvalidChatOrderApprovalError extends Error {
  constructor() {
    super("The order approval is invalid or expired.");
    this.name = "InvalidChatOrderApprovalError";
  }
}

function getApprovalKey(): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new ChatOrderApprovalConfigurationError();
  }

  return createHmac("sha256", secret).update(APPROVAL_KEY_CONTEXT).digest();
}

export function createChatOrderApprovalHandle(
  userId: string,
  confirmationId: string,
  expiresAt: string,
  now = new Date(),
): string {
  return sealChatOrderApprovalHandle(
    {
      version: 1,
      userId,
      confirmationId,
      expiresAt: Date.parse(expiresAt),
      step: "ordinary",
    },
    now,
  );
}

export function createChatHighValueApprovalHandle(
  userId: string,
  confirmationId: string,
  total: number,
  expiresAt: string,
  now = new Date(),
): string {
  return sealChatOrderApprovalHandle(
    {
      version: 1,
      userId,
      confirmationId,
      expiresAt: Date.parse(expiresAt),
      step: "high_value",
      total,
    },
    now,
  );
}

function sealChatOrderApprovalHandle(
  payloadInput: z.input<typeof approvalPayloadSchema>,
  now: Date,
): string {
  const parsedExpiry = payloadInput.expiresAt;
  if (
    !Number.isFinite(parsedExpiry) ||
    parsedExpiry <= now.getTime() ||
    parsedExpiry > now.getTime() + ORDER_CONFIRMATION_LIFETIME_MS
  ) {
    throw new InvalidChatOrderApprovalError();
  }

  const parsedPayload = approvalPayloadSchema.safeParse(payloadInput);
  if (!parsedPayload.success) throw new InvalidChatOrderApprovalError();
  const payload = parsedPayload.data;
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", getApprovalKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(payload), "utf8"),
    cipher.final(),
  ]);

  return [
    iv.toString("base64url"),
    encrypted.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
  ].join(".");
}

export function openChatOrderApprovalHandle(
  handle: string,
  userId: string,
  now = new Date(),
): {
  confirmationId: string;
  step: "ordinary" | "high_value";
  total?: number;
} {
  const key = getApprovalKey();
  if (handle.length > 2_048) throw new InvalidChatOrderApprovalError();

  try {
    const [encodedIv, encodedPayload, encodedTag, extra] = handle.split(".");
    if (
      !encodedIv ||
      !encodedPayload ||
      !encodedTag ||
      extra !== undefined ||
      !/^[A-Za-z0-9_-]+$/.test(encodedIv) ||
      !/^[A-Za-z0-9_-]+$/.test(encodedPayload) ||
      !/^[A-Za-z0-9_-]+$/.test(encodedTag)
    ) {
      throw new InvalidChatOrderApprovalError();
    }

    const iv = Buffer.from(encodedIv, "base64url");
    const encrypted = Buffer.from(encodedPayload, "base64url");
    const tag = Buffer.from(encodedTag, "base64url");
    if (iv.byteLength !== IV_LENGTH || tag.byteLength !== TAG_LENGTH) {
      throw new InvalidChatOrderApprovalError();
    }

    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]).toString("utf8");
    const parsed = approvalPayloadSchema.safeParse(JSON.parse(plaintext) as unknown);
    if (
      !parsed.success ||
      parsed.data.userId !== userId ||
      parsed.data.expiresAt <= now.getTime()
    ) {
      throw new InvalidChatOrderApprovalError();
    }

    return {
      confirmationId: parsed.data.confirmationId,
      step: parsed.data.step ?? "ordinary",
      ...(parsed.data.total === undefined ? {} : { total: parsed.data.total }),
    };
  } catch (error) {
    if (error instanceof InvalidChatOrderApprovalError) throw error;
    throw new InvalidChatOrderApprovalError();
  }
}
