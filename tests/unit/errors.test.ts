import { describe, expect, it } from "vitest";
import { safeErrorSummary } from "../../lib/server/errors";

describe("safe server error summaries", () => {
  it("reports whitelisted error codes and cause chains without logging messages", () => {
    const cause = Object.assign(new Error("private connection detail"), {
      code: "23505",
    });
    const error = new Error("password-bearing wrapper", { cause });

    expect(safeErrorSummary(error)).toBe("Error <- Error[23505]");
    expect(safeErrorSummary(error)).not.toContain("private connection detail");
    expect(safeErrorSummary(error)).not.toContain("password-bearing wrapper");
  });

  it("does not include arbitrary code values", () => {
    const error = Object.assign(new Error("hidden"), {
      code: "do-not-print-this",
    });

    expect(safeErrorSummary(error)).toBe("Error");
  });
});
