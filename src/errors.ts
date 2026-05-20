export type ErrorCode =
  | "RUNTIME"
  | "USAGE"
  | "OVERLAP"
  | "CONFLICT"
  | "NOT_FOUND";

export const EXIT_CODES: Record<ErrorCode, number> = {
  RUNTIME: 1,
  USAGE: 2,
  OVERLAP: 3,
  CONFLICT: 3,
  NOT_FOUND: 4,
};

export class CliError extends Error {
  readonly code: ErrorCode;
  readonly details?: Record<string, unknown>;
  constructor(message: string, code: ErrorCode, details?: Record<string, unknown>) {
    super(message);
    this.name = "CliError";
    this.code = code;
    this.details = details;
  }
}

export function exitCodeFor(code: ErrorCode): number {
  return EXIT_CODES[code] ?? 1;
}
