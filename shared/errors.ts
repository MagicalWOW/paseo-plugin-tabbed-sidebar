export function formatError(error: unknown): string {
  if (error instanceof Error) return error.message || error.name || "Unknown error";
  if (error && typeof error === "object") {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === "string" && msg) return msg;
  }
  try {
    return String(error);
  } catch {
    return "Unknown error";
  }
}
