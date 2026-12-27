import type { McpSessionService } from "./session-manager";

export async function handleStandaloneHttpRequest(
  request: Request,
  service: Pick<McpSessionService, "handle">,
): Promise<Response> {
  const pathname = new URL(request.url).pathname;

  if (pathname === "/healthz") {
    if (request.method === "GET") {
      return Response.json(
        { ok: true },
        {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }
    return new Response(null, {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }

  if (pathname !== "/mcp") {
    return new Response(null, {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }

  return service.handle(request);
}
