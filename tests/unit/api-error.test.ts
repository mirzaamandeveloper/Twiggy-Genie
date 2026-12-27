import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  unstable_rethrow: vi.fn(),
}));

import { ApiError as FrameworkNeutralApiError } from "../../lib/server/api-error";
import {
  ApiError as NextApiError,
  errorResponse,
} from "../../lib/server/http";

describe("framework-neutral ApiError", () => {
  it("preserves its fields and constructor identity through the Next.js adapter", () => {
    expect(NextApiError).toBe(FrameworkNeutralApiError);

    const error = new FrameworkNeutralApiError(
      409,
      "STALE_CONFIRMATION",
      "Preview the order again.",
    );

    expect(error).toBeInstanceOf(NextApiError);
    expect(error.status).toBe(409);
    expect(error.code).toBe("STALE_CONFIRMATION");
    expect(error.message).toBe("Preview the order again.");
  });

  it("keeps the Next.js error response contract", async () => {
    const response = errorResponse(
      new FrameworkNeutralApiError(
        409,
        "STALE_CONFIRMATION",
        "Preview the order again.",
      ),
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "STALE_CONFIRMATION",
        message: "Preview the order again.",
      },
    });
  });
});
