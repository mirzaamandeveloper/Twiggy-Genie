import { describe, expect, it } from "vitest";
import { isSameOriginRequest } from "../../lib/server/csrf";

function request(headers: Record<string, string> = {}): Request {
  return new Request("https://twiggy.example/api/auth/login", { headers });
}

describe("same-origin mutation checks", () => {
  it("rejects missing, null, and malformed Origin headers", () => {
    expect(isSameOriginRequest(request(), "https://twiggy.example")).toBe(false);
    expect(
      isSameOriginRequest(request({ origin: "null" }), "https://twiggy.example"),
    ).toBe(false);
    expect(
      isSameOriginRequest(request({ origin: "not-an-origin" }), "https://twiggy.example"),
    ).toBe(false);
  });

  it("rejects foreign origins and origin values containing paths", () => {
    expect(
      isSameOriginRequest(request({ origin: "https://attacker.example" }), "https://twiggy.example"),
    ).toBe(false);
    expect(
      isSameOriginRequest(
        request({ origin: "https://twiggy.example/path" }),
        "https://twiggy.example",
      ),
    ).toBe(false);
  });

  it("accepts the configured same origin and rejects a mismatched Host header", () => {
    expect(
      isSameOriginRequest(
        request({ origin: "https://twiggy.example" }),
        "https://twiggy.example/",
      ),
    ).toBe(true);
    expect(
      isSameOriginRequest(
        request({
          origin: "https://twiggy.example",
          host: "attacker.example",
        }),
        "https://twiggy.example",
      ),
    ).toBe(false);
  });

  it("requires a configured public origin in production", () => {
    const originalNodeEnv = process.env.NODE_ENV;
    const originalAppUrl = process.env.APP_URL;
    try {
      Reflect.set(process.env, "NODE_ENV", "production");
      Reflect.deleteProperty(process.env, "APP_URL");
      expect(isSameOriginRequest(request({ origin: "https://twiggy.example" }))).toBe(
        false,
      );
    } finally {
      if (originalNodeEnv === undefined) {
        Reflect.deleteProperty(process.env, "NODE_ENV");
      } else {
        Reflect.set(process.env, "NODE_ENV", originalNodeEnv);
      }
      if (originalAppUrl === undefined) {
        Reflect.deleteProperty(process.env, "APP_URL");
      } else {
        Reflect.set(process.env, "APP_URL", originalAppUrl);
      }
    }
  });
});
