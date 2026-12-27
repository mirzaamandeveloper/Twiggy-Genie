import { describe, expect, it } from "vitest";
import { resolveClientAddress } from "../../lib/server/rate-limit";

const proxySecret = "test-only-trusted-proxy-secret-32-bytes";

function request(headers: Record<string, string> = {}): Request {
  return new Request("https://twiggy.example/api", { headers });
}

describe("trusted client address resolution", () => {
  it("does not trust spoofed forwarding headers without a configured proxy secret", () => {
    const result = resolveClientAddress(
      request({
        "x-forwarded-for": "198.51.100.7",
        "x-real-ip": "198.51.100.8",
      }),
      { environment: "production", trustedProxySecret: null },
    );

    expect(result).toEqual({ available: false });
  });

  it("fails closed when proxy authentication or a reliable IP is missing", () => {
    expect(
      resolveClientAddress(request({ "x-forwarded-for": "198.51.100.7" }), {
        environment: "production",
        trustedProxySecret: proxySecret,
      }),
    ).toEqual({ available: false });

    expect(
      resolveClientAddress(
        request({ "x-twiggy-proxy-secret": proxySecret }),
        { environment: "production", trustedProxySecret: proxySecret },
      ),
    ).toEqual({ available: false });
  });

  it("rejects invalid, multi-hop, and incorrectly authenticated proxy values", () => {
    for (const forwardedFor of [
      "not-an-ip",
      "198.51.100.7, 203.0.113.4",
    ]) {
      expect(
        resolveClientAddress(
          request({
            "x-twiggy-proxy-secret": proxySecret,
            "x-forwarded-for": forwardedFor,
          }),
          { environment: "production", trustedProxySecret: proxySecret },
        ),
      ).toEqual({ available: false });
    }

    expect(
      resolveClientAddress(
        request({
          "x-twiggy-proxy-secret": "wrong-secret",
          "x-forwarded-for": "198.51.100.7",
        }),
        { environment: "production", trustedProxySecret: proxySecret },
      ),
    ).toEqual({ available: false });
  });

  it("uses a valid single IP only with the trusted proxy secret and ignores x-real-ip", () => {
    const result = resolveClientAddress(
      request({
        "x-twiggy-proxy-secret": proxySecret,
        "x-forwarded-for": "2001:db8::7",
        "x-real-ip": "198.51.100.8",
      }),
      { environment: "production", trustedProxySecret: proxySecret },
    );

    expect(result).toEqual({ available: true, address: "2001:db8::7" });
  });

  it("ignores forwarding headers in non-production environments", () => {
    const first = resolveClientAddress(
      request({ "x-forwarded-for": "198.51.100.7" }),
      { environment: "test" },
    );
    const second = resolveClientAddress(
      request({ "x-forwarded-for": "203.0.113.9" }),
      { environment: "test" },
    );

    expect(first).toEqual(second);
    expect(first).toMatchObject({ available: true });
  });
});
