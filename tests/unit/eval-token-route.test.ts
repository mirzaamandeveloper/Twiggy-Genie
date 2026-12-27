import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "../../app/api/eval/token/route";

const mocks = vi.hoisted(() => {
  const database = {};
  return {
    database,
    getDb: vi.fn(() => database),
    resolveClientAddress: vi.fn(),
    consumeRateLimit: vi.fn(),
    createEvaluationUserAndToken: vi.fn(),
  };
});

vi.mock("../../db/client", () => ({
  getDb: mocks.getDb,
}));

vi.mock("../../lib/server/rate-limit", () => ({
  consumeRateLimit: mocks.consumeRateLimit,
  resolveClientAddress: mocks.resolveClientAddress,
}));

vi.mock("../../services/auth", () => ({
  createEvaluationUserAndToken: mocks.createEvaluationUserAndToken,
}));

function evaluationTokenRequest(): Request {
  return new Request("http://localhost:3000/api/eval/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      diet: "veg",
      allergens: [],
      city: "Hyderabad",
      budget: 500,
    }),
  });
}

describe("POST /api/eval/token", () => {
  beforeEach(() => {
    vi.stubEnv("EVALUATION_TOKEN_ISSUANCE_ENABLED", undefined);
    mocks.getDb.mockClear();
    mocks.resolveClientAddress.mockReset();
    mocks.resolveClientAddress.mockReturnValue({
      available: true,
      address: "198.51.100.7",
    });
    mocks.consumeRateLimit.mockReset();
    mocks.consumeRateLimit.mockResolvedValue({
      allowed: true,
      retryAfterSeconds: 60,
    });
    mocks.createEvaluationUserAndToken.mockReset();
    mocks.createEvaluationUserAndToken.mockResolvedValue("mock-evaluation-token");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([
    ["unset", undefined],
    ["false", "false"],
  ])("is disabled by default or when explicitly set to %s", async (_label, value) => {
    if (value !== undefined) {
      vi.stubEnv("EVALUATION_TOKEN_ISSUANCE_ENABLED", value);
    }

    const response = await POST(evaluationTokenRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: {
        code: "EVALUATION_TOKEN_UNAVAILABLE",
        message: "Evaluation token issuance is temporarily unavailable.",
      },
    });
    expect(mocks.getDb).not.toHaveBeenCalled();
    expect(mocks.consumeRateLimit).not.toHaveBeenCalled();
    expect(mocks.createEvaluationUserAndToken).not.toHaveBeenCalled();
  });

  it("issues an evaluation token only when explicitly enabled and rate-limited", async () => {
    vi.stubEnv("EVALUATION_TOKEN_ISSUANCE_ENABLED", "true");

    const response = await POST(evaluationTokenRequest());

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ token: "mock-evaluation-token" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.consumeRateLimit).toHaveBeenCalledWith(
      mocks.database,
      "198.51.100.7",
      { action: "eval-token", limit: 60, windowMs: 60 * 60 * 1_000 },
    );
    expect(mocks.createEvaluationUserAndToken).toHaveBeenCalledWith(
      { diet: "veg", allergens: [], city: "Hyderabad", budget: 500 },
      mocks.database,
    );
  });

  it("fails closed and logs a safe diagnostic for invalid configuration", async () => {
    vi.stubEnv("EVALUATION_TOKEN_ISSUANCE_ENABLED", "yes");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await POST(evaluationTokenRequest());
    const loggedOutput = consoleError.mock.calls.flat().join(" ");

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: {
        code: "EVALUATION_TOKEN_UNAVAILABLE",
        message: "Evaluation token issuance is temporarily unavailable.",
      },
    });
    expect(loggedOutput).toContain("Invalid EVALUATION_TOKEN_ISSUANCE_ENABLED");
    expect(loggedOutput).not.toContain("yes");
    expect(mocks.getDb).not.toHaveBeenCalled();
  });

  it("preserves rate limiting when issuance is enabled", async () => {
    vi.stubEnv("EVALUATION_TOKEN_ISSUANCE_ENABLED", "true");
    mocks.consumeRateLimit.mockResolvedValue({
      allowed: false,
      retryAfterSeconds: 17,
    });

    const response = await POST(evaluationTokenRequest());

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("17");
    expect(mocks.createEvaluationUserAndToken).not.toHaveBeenCalled();
  });

  it("fails closed when a trusted client address is unavailable", async () => {
    vi.stubEnv("EVALUATION_TOKEN_ISSUANCE_ENABLED", "true");
    mocks.resolveClientAddress.mockReturnValue({ available: false });

    const response = await POST(evaluationTokenRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: {
        code: "RATE_LIMIT_UNAVAILABLE",
        message: "Token issuance is temporarily unavailable.",
      },
    });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
});
