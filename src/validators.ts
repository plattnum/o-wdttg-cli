import { CliError } from "./errors.ts";

export const MONTH_RE = /^\d{4}-\d{2}$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const DATETIME_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

export function assertMonth(value: string, flagName: string): void {
  if (!MONTH_RE.test(value)) {
    throw new CliError(
      `${flagName} must be YYYY-MM (got "${value}")`,
      "USAGE",
    );
  }
}

export function assertDate(value: string, flagName: string): void {
  if (!DATE_RE.test(value)) {
    throw new CliError(
      `${flagName} must be YYYY-MM-DD (got "${value}")`,
      "USAGE",
    );
  }
}

export function assertDateTime(value: string, flagName: string): void {
  if (!DATETIME_RE.test(value)) {
    throw new CliError(
      `${flagName} must be "YYYY-MM-DD HH:mm" (got "${value}")`,
      "USAGE",
    );
  }
}
