import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  ChatOrderApprovalConfigurationError,
  createChatHighValueApprovalHandle,
  createChatOrderApprovalHandle,
  InvalidChatOrderApprovalError,
  openChatOrderApprovalHandle,
} from "../../lib/server/chat-order-approval";

const userId = "d57064e3-8aee-4123-9b49-e349a5aa7a0b";
const otherUserId = "95a6355b-d7d2-46e1-9bc2-41f91eb058c7";
const confirmationId = "a".repeat(43);
const now = new Date("2026-06-20T12:00:00.000Z");

describe("sealed chat order approval handles", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("seals confirmation IDs and binds the handle to its user and expiry", () => {
    vi.stubEnv("AUTH_SECRET", "a-test-secret-longer-than-thirty-two-bytes");
    const handle = createChatOrderApprovalHandle(
      userId,
      confirmationId,
      new Date(now.getTime() + 60_000).toISOString(),
      now,
    );

    expect(handle).not.toContain(confirmationId);
    expect(
      openChatOrderApprovalHandle(handle, userId, now).confirmationId,
    ).toBe(confirmationId);
    expect(openChatOrderApprovalHandle(handle, userId, now).step).toBe(
      "ordinary",
    );
    expect(() =>
      openChatOrderApprovalHandle(handle, otherUserId, now),
    ).toThrow(InvalidChatOrderApprovalError);
    expect(() =>
      openChatOrderApprovalHandle(
        handle,
        userId,
        new Date(now.getTime() + 60_000),
      ),
    ).toThrow(InvalidChatOrderApprovalError);
  });

  it("seals a separate high-value step to the server-calculated total", () => {
    vi.stubEnv("AUTH_SECRET", "a-test-secret-longer-than-thirty-two-bytes");
    const handle = createChatHighValueApprovalHandle(
      userId,
      confirmationId,
      2_001,
      new Date(now.getTime() + 60_000).toISOString(),
      now,
    );

    expect(handle).not.toContain(confirmationId);
    expect(openChatOrderApprovalHandle(handle, userId, now)).toEqual({
      confirmationId,
      step: "high_value",
      total: 2_001,
    });
    expect(() =>
      createChatHighValueApprovalHandle(
        userId,
        confirmationId,
        2_000,
        new Date(now.getTime() + 60_000).toISOString(),
        now,
      ),
    ).toThrow(InvalidChatOrderApprovalError);
  });

  it("rejects tampered, malformed, and unconfigured handles", () => {
    vi.stubEnv("AUTH_SECRET", "a-test-secret-longer-than-thirty-two-bytes");
    const handle = createChatOrderApprovalHandle(
      userId,
      confirmationId,
      new Date(now.getTime() + 60_000).toISOString(),
      now,
    );
    const [iv, payload, tag] = handle.split(".");
    if (!iv || !payload || !tag) throw new Error("Invalid test fixture handle.");
    const changedPayload = `${payload.startsWith("A") ? "B" : "A"}${payload.slice(1)}`;

    expect(() =>
      openChatOrderApprovalHandle(`${iv}.${changedPayload}.${tag}`, userId, now),
    ).toThrow(InvalidChatOrderApprovalError);
    expect(() =>
      openChatOrderApprovalHandle("not-a-valid-handle", userId, now),
    ).toThrow(InvalidChatOrderApprovalError);

    vi.stubEnv("AUTH_SECRET", "");
    expect(() =>
      createChatOrderApprovalHandle(
        userId,
        confirmationId,
        new Date(now.getTime() + 60_000).toISOString(),
        now,
      ),
    ).toThrow(ChatOrderApprovalConfigurationError);
  });

  it("refuses handles with an invalid or excessively distant expiry", () => {
    vi.stubEnv("AUTH_SECRET", "a-test-secret-longer-than-thirty-two-bytes");

    expect(() =>
      createChatOrderApprovalHandle(
        userId,
        confirmationId,
        new Date(now.getTime() - 1).toISOString(),
        now,
      ),
    ).toThrow(InvalidChatOrderApprovalError);
    expect(() =>
      createChatOrderApprovalHandle(
        userId,
        confirmationId,
        new Date(now.getTime() + 10 * 60_000).toISOString(),
        now,
      ),
    ).toThrow(InvalidChatOrderApprovalError);
  });
});
