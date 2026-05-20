import { CliError } from "./errors.ts";

export function renderJson(data: unknown): string {
  return JSON.stringify(data, null, 2);
}

export function renderError(err: unknown): string {
  if (err instanceof CliError) {
    const envelope: Record<string, unknown> = { error: err.message, code: err.code };
    if (err.details) envelope.details = err.details;
    return JSON.stringify(envelope);
  }
  const message = err instanceof Error ? err.message : String(err);
  return JSON.stringify({ error: message, code: "RUNTIME" });
}
