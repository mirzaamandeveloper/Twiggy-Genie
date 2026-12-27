import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import * as nextApproval from "../../lib/server/mcp-order-approval";
import {
  MCP_ORDER_APPROVAL_TIMEOUT_MS,
  McpOrderApprovalTimeoutError,
  InvalidMcpOrderApprovalStateError,
  openMcpOrderApprovalState,
  sealMcpOrderApprovalState,
  withMcpOrderApprovalTimeout,
} from "../../lib/server/mcp-order-approval-core";

const userId = "d57064e3-8aee-4123-9b49-e349a5aa7a0b";
const otherUserId = "95a6355b-d7d2-46e1-9bc2-41f91eb058c7";
const confirmationHash = "a".repeat(64);
const cartFingerprint = "b".repeat(64);
const now = new Date("2026-06-20T12:00:00.000Z");
const baseState = {
  userId,
  confirmationHash,
  cartFingerprint,
  total: 2_001,
  expiresAt: now.getTime() + 60_000,
  roundExpiresAt: now.getTime() + 20_000,
  phase: "high_value" as const,
};

describe("sealed MCP order elicitation state", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("keeps the Next.js server-only module as a wrapper around the shared core", () => {
    expect(nextApproval.sealMcpOrderApprovalState).toBe(
      sealMcpOrderApprovalState,
    );
    expect(nextApproval.openMcpOrderApprovalState).toBe(
      openMcpOrderApprovalState,
    );
    expect(nextApproval.withMcpOrderApprovalTimeout).toBe(
      withMcpOrderApprovalTimeout,
    );
  });

  it("encrypts state and binds it to user, confirmation, cart, amount, and phase", () => {
    vi.stubEnv("AUTH_SECRET", "a-test-secret-longer-than-thirty-two-bytes");
    const state = sealMcpOrderApprovalState(baseState, now);

    expect(state).not.toContain(userId);
    expect(state).not.toContain(confirmationHash);
    expect(
      openMcpOrderApprovalState(state, userId, confirmationHash, now),
    ).toEqual({ version: 1, ...baseState });
    expect(() =>
      openMcpOrderApprovalState(state, otherUserId, confirmationHash, now),
    ).toThrow(InvalidMcpOrderApprovalStateError);
    expect(() =>
      openMcpOrderApprovalState(state, userId, "c".repeat(64), now),
    ).toThrow(InvalidMcpOrderApprovalStateError);
  });

  it("rejects tampered, expired, and invalid high-value state", () => {
    vi.stubEnv("AUTH_SECRET", "a-test-secret-longer-than-thirty-two-bytes");
    const state = sealMcpOrderApprovalState(baseState, now);
    const [iv, ciphertext, tag] = state.split(".");
    if (!iv || !ciphertext || !tag) throw new Error("Invalid state fixture.");
    const changedCiphertext = `${ciphertext.startsWith("A") ? "B" : "A"}${ciphertext.slice(1)}`;

    expect(() =>
      openMcpOrderApprovalState(
        `${iv}.${changedCiphertext}.${tag}`,
        userId,
        confirmationHash,
        now,
      ),
    ).toThrow(InvalidMcpOrderApprovalStateError);
    expect(() =>
      openMcpOrderApprovalState(state, userId, confirmationHash, new Date(now.getTime() + 20_000)),
    ).toThrow(InvalidMcpOrderApprovalStateError);
    expect(() =>
      sealMcpOrderApprovalState(
        { ...baseState, total: 2_000 },
        now,
      ),
    ).toThrow(InvalidMcpOrderApprovalStateError);
  });

  it("times out elicitation deterministically and leaves state unopened", async () => {
    vi.useFakeTimers();
    vi.stubEnv("AUTH_SECRET", "a-test-secret-longer-than-thirty-two-bytes");
    try {
      const timedOperation = withMcpOrderApprovalTimeout(
        () => new Promise<unknown>(() => {}),
      );
      const timeoutExpectation = expect(timedOperation).rejects.toBeInstanceOf(
        McpOrderApprovalTimeoutError,
      );

      await vi.advanceTimersByTimeAsync(MCP_ORDER_APPROVAL_TIMEOUT_MS);
      await timeoutExpectation;

      const fixedNow = Date.now();
      const state = sealMcpOrderApprovalState(
        {
          ...baseState,
          expiresAt: fixedNow + 60_000,
          roundExpiresAt: fixedNow + MCP_ORDER_APPROVAL_TIMEOUT_MS,
        },
        new Date(),
      );
      await vi.advanceTimersByTimeAsync(MCP_ORDER_APPROVAL_TIMEOUT_MS);
      expect(() =>
        openMcpOrderApprovalState(
          state,
          userId,
          confirmationHash,
          new Date(Date.now()),
        ),
      ).toThrow(InvalidMcpOrderApprovalStateError);
    } finally {
      vi.useRealTimers();
    }
  });
});
