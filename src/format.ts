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

export function renderTable(data: unknown, columns?: string[]): string {
  if (Array.isArray(data)) return renderArrayTable(data, columns);
  if (data === null) return "null";
  if (typeof data === "object") return renderObjectTable(data as Record<string, unknown>);
  return String(data);
}

function renderArrayTable(rows: unknown[], columns?: string[]): string {
  if (rows.length === 0) return "(no rows)";
  const cols = columns ?? Object.keys(rows[0] as Record<string, unknown>);
  const matrix = rows.map((row) =>
    cols.map((c) => stringifyCell((row as Record<string, unknown>)[c])),
  );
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
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      out.push(...flatten(v as Record<string, unknown>, key));
    } else {
      out.push([key, stringifyCell(v)]);
    }
  }
  return out;
}

function stringifyCell(v: unknown): string {
  if (v === null) return "null";
  if (v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return JSON.stringify(v);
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
