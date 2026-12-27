import { jsonError } from "./http";

function parseOrigin(value: string): URL | null {
  if (value.trim() !== value) return null;

  try {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

export function isSameOriginRequest(
  request: Request,
  configuredAppUrl = process.env.APP_URL,
): boolean {
  const originHeader = request.headers.get("origin");
  if (!originHeader || originHeader === "null") return false;

  const origin = parseOrigin(originHeader);
  if (!origin) return false;

  let expectedOrigin: string | null = null;
  if (configuredAppUrl) {
    const appUrl = parseOrigin(configuredAppUrl);
    if (!appUrl) return false;
    expectedOrigin = appUrl.origin;
  } else if (process.env.NODE_ENV !== "production") {
    try {
      expectedOrigin = new URL(request.url).origin;
    } catch {
      return false;
    }
  }

  if (!expectedOrigin || origin.origin !== expectedOrigin) return false;

  const hostHeader = request.headers.get("host");
  if (hostHeader && hostHeader.toLowerCase() !== origin.host.toLowerCase()) {
    return false;
  }

  return true;
}

export function sameOriginError(request: Request): Response | null {
  return isSameOriginRequest(request)
    ? null
    : jsonError(
        403,
        "INVALID_ORIGIN",
        "This request must originate from the application.",
      );
}
