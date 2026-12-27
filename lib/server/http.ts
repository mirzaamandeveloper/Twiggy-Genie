import { z } from "zod";
import { unstable_rethrow } from "next/navigation";
import { safeErrorSummary } from "./errors";
import { ApiError } from "./api-error";

export { ApiError } from "./api-error";

export async function parseJson<S extends z.ZodType>(
  request: Request,
  schema: S,
): Promise<z.output<S>> {
  const contentType = request.headers.get("content-type")?.split(";")[0].trim();
  if (contentType !== "application/json") {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send a JSON request body.");
  }

  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > 16_384) {
    throw new ApiError(413, "REQUEST_TOO_LARGE", "The request body is too large.");
  }

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ApiError(400, "INVALID_JSON", "The request body must be valid JSON.");
  }

  const result = schema.safeParse(body);
  if (!result.success) {
    throw new ApiError(400, "INVALID_REQUEST", "One or more request fields are invalid.");
  }

  return result.data;
}

export function errorResponse(error: unknown): Response {
  unstable_rethrow(error);

  if (error instanceof ApiError) {
    return Response.json(
      { error: { code: error.code, message: error.message } },
      { status: error.status },
    );
  }

  console.error(`API request failed (${safeErrorSummary(error)}).`);

  return Response.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "The request could not be completed.",
      },
    },
    { status: 500 },
  );
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  headers?: HeadersInit,
): Response {
  return Response.json({ error: { code, message } }, { status, headers });
}
