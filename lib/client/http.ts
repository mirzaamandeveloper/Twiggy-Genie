export interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
  };
}

export async function readApiError(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as ApiErrorPayload;
    return (
      payload.error?.message ||
      "The request could not be completed. Please try again."
    );
  } catch {
    return "The request could not be completed. Please try again.";
  }
}

export async function postJson<T>(
  path: string,
  body: unknown,
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const response = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      return { ok: false, error: await readApiError(response) };
    }
    return { ok: true, data: (await response.json()) as T };
  } catch {
    return {
      ok: false,
      error: "The network request failed. Please check your connection.",
    };
  }
}
