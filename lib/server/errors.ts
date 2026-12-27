export function safeErrorSummary(error: unknown): string {
  const visited = new Set<object>();
  const summaries: string[] = [];
  let current: unknown = error;

  while (
    typeof current === "object" &&
    current !== null &&
    !visited.has(current) &&
    summaries.length < 4
  ) {
    visited.add(current);
    const name =
      current instanceof Error &&
      /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(current.name)
        ? current.name
        : "Error";
    const code =
      "code" in current &&
      typeof current.code === "string" &&
      (/^[A-Z0-9]{5}$/.test(current.code) ||
        /^E[A-Z0-9_]{1,63}$/.test(current.code) ||
        /^ERR_[A-Z0-9_]{1,60}$/.test(current.code))
        ? `[${current.code}]`
        : "";
    summaries.push(`${name}${code}`);
    current = "cause" in current ? current.cause : undefined;
  }

  return summaries.join(" <- ") || "UnknownError";
}
