import { CliError } from "./errors.ts";
import type { OutputFormat } from "./types.ts";

export interface FormatOptions {
  format: OutputFormat;
  /** Preferred column ordering for table mode on arrays. */
  columns?: string[];
}

export function render(data: unknown, opts: FormatOptions): string {
  if (opts.format === "json") return renderJson(data);
  return renderTable(data, opts.columns);
}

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

function renderTable(data: unknown, columns?: string[]): string {
  if (data === null || data === undefined) return "";
  if (Array.isArray(data)) return renderArrayTable(data, columns);
  if (isPlainObject(data)) return renderObjectTable(data);
  return stringifyCell(data);
}

function renderArrayTable(rows: unknown[], columns?: string[]): string {
  if (rows.length === 0) return "(no rows)";
  const first = rows[0];
  const cols =
    columns ??
    (isPlainObject(first) ? Object.keys(first) : []);
  const matrix = rows.map((row) => {
    if (!isPlainObject(row)) return cols.map(() => stringifyCell(row));
    return cols.map((c) => stringifyCell(row[c]));
  });
  return renderMatrix(cols, matrix);
}

function renderObjectTable(obj: Record<string, unknown>): string {
  const flat = flatten(obj);
  if (flat.length === 0) return "(empty)";
  return renderMatrix(["field", "value"], flat.map(([k, v]) => [k, v]));
}

function flatten(obj: Record<string, unknown>, prefix = ""): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (isPlainObject(v)) {
      out.push(...flatten(v, key));
    } else {
      out.push([key, stringifyCell(v)]);
    }
  }
  return out;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function stringifyCell(v: unknown): string {
  if (v === null) return "null";
  if (v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (typeof v === "symbol" || typeof v === "function") return String(v);
  // Date, Map, Set, RegExp, plain non-Object class instances, nested arrays
  return JSON.stringify(v) ?? String(v);
}

function renderMatrix(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => r[i]?.length ?? 0)),
  );
  const pad = (cells: string[]) =>
    cells.map((c, i) => c.padEnd(widths[i])).join("  ");
  const lines = [
    pad(headers),
    pad(widths.map((w) => "-".repeat(w))),
    ...rows.map((r) => pad(r)),
  ];
  return lines.join("\n");
}
