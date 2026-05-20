# wdttg-obsidian CLI — `--output table` formatter

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a `--output table` global flag that renders human-readable terminal tables for every existing subcommand, while keeping `--output json` (current behavior) as the default.

**Architecture:** A single pure module `cli/src/format.ts` exports `render(data, opts)` that dispatches on `opts.format`. For `json` it's `JSON.stringify(data, null, 2)`. For `table` it renders an array-of-objects as a columnar table or a single object as a flattened `field=value` table. Each command optionally passes a `columns: string[]` ordering hint; the renderer falls back to first-row keys if absent. Every command's action handler routes through this module instead of calling `renderJson` directly.

**Tech Stack:** Bun, TypeScript, `commander`, `bun:test`. No new dependencies.

**Reference design:** [`docs/superpowers/specs/2026-05-19-wdttg-obsidian-cli-design.md`](../specs/2026-05-19-wdttg-obsidian-cli-design.md) §5.2 (global `--output` flag) and §6.1 (stdout shape). Clients/projects/activities CRUD and reports are explicitly deferred — see `docs/superpowers/plans/` for the per-phase history. This formatter plan covers only what spec §5.2 calls "json | table"; YAML and CSV are dropped from scope.

**Branch:** `feat/wdttg-obsidian-cli` (stacked on top of Phase B). Latest tip: `10ed33b`.

**Scope boundaries:**
- Only `json` and `table` output formats. YAML and CSV are out — defer until a real consumer asks.
- No changes to plugin source or to which commands exist. Every existing subcommand keeps its current behavior under `--output json`.
- Error envelopes on stderr stay one-line JSON regardless of `--output` (spec §6.1 — errors are always machine-parseable).
- Version bumps to `0.3.0` (minor, new feature).

---

## Files this plan creates or modifies

| Path | Change | Responsibility |
|---|---|---|
| `cli/src/format.ts` | **create** | `render(data, opts)` dispatcher. Pure functions: `renderJson(data)`, `renderTable(data, columns?)`. Table renderer handles arrays-of-objects (columnar) and single objects (flat key=value). |
| `cli/src/output.ts` | modify | Re-export `renderJson` from `format.ts` for back-compat OR delete the file once all callers migrate (decide in Task 2 based on `renderError` placement — keeping `renderError` in `output.ts` is the cleanest split). |
| `cli/tests/format.test.ts` | **create** | TDD coverage for the renderer: JSON path, table-array path, table-single-object path, column-hint behavior, empty inputs, nested-object flattening. |
| `cli/src/types.ts` | modify | Add `OutputFormat` type and `output?: OutputFormat` to `GlobalOpts`. |
| `cli/src/main.ts` | modify | Declare `--output <fmt>` as a global program option with default `"json"`. |
| `cli/src/commands/vault.ts` | modify | Both subcommands' actions route through `render(...)`. No column hint for either. |
| `cli/src/commands/entry.ts` | modify | All 6 subcommand actions route through `render(...)`. Single shared `ENTRY_COLUMNS` constant for the entry-shape commands. |
| `cli/package.json` | modify | Bump version to `0.3.0`. |

No plugin-side changes.

---

## Task 1: `format.ts` pure module (TDD)

**Files:**
- Create: `cli/src/format.ts`
- Create: `cli/tests/format.test.ts`
- Modify: `cli/src/types.ts` (add `OutputFormat` type)

The renderer is fully pure — no I/O, no Bun-specific APIs. Two paths under `--output table`:

1. **Array of objects:** columnar table with header row, dash-line separator, padded data rows. Columns come from `opts.columns` if given, else from the first row's keys. Missing keys render as empty strings.
2. **Single object (or scalar):** flat 2-column table `field | value` with nested objects rendered as dot-notation keys (`vault.name`, `plugin.version`). Arrays inside the object stringify as JSON.

Empty arrays render as `(no rows)` to stderr-friendly output. Empty objects render as `(empty)`. These match the bash/jq idiom of "I asked, you said nothing."

- [ ] **Step 1: Add `OutputFormat` to `cli/src/types.ts`**

Append at the end of `cli/src/types.ts`:

```ts
/**
 * Supported `--output` formats. JSON is the default and is the machine-readable
 * canonical shape. Table is for terminal humans.
 */
export type OutputFormat = "json" | "table";
```

Modify the existing `GlobalOpts` interface:

```ts
export interface GlobalOpts {
  vault?: string;
  verbose?: boolean;
  output?: OutputFormat;
}
```

(The new `output?` field is the only change.)

- [ ] **Step 2: Write the failing tests in `cli/tests/format.test.ts`**

```ts
import { describe, expect, it } from "bun:test";
import { render } from "../src/format.ts";

describe("render — json", () => {
  it("pretty-prints objects", () => {
    expect(render({ a: 1 }, { format: "json" })).toBe('{\n  "a": 1\n}');
  });

  it("pretty-prints arrays", () => {
    expect(render([1, 2], { format: "json" })).toBe("[\n  1,\n  2\n]");
  });
});

describe("render — table (array of objects)", () => {
  it("renders header + rows from first-row keys when no columns hint", () => {
    const out = render(
      [
        { a: "1", b: "two" },
        { a: "3", b: "four" },
      ],
      { format: "table" },
    );
    const lines = out.split("\n");
    expect(lines[0]).toBe("a  b   ");
    expect(lines[1]).toBe("-  ----");
    expect(lines[2]).toBe("1  two ");
    expect(lines[3]).toBe("3  four");
  });

  it("honors columns hint and fills missing keys with empty string", () => {
    const out = render(
      [
        { a: "1", b: "two" },
        { a: "3" }, // b missing
      ],
      { format: "table", columns: ["a", "b", "c"] },
    );
    const lines = out.split("\n");
    expect(lines[0]).toBe("a  b    c");
    expect(lines[2]).toBe("1  two  ");
    expect(lines[3]).toBe("3       ");
  });

  it("stringifies non-string cell values (numbers, booleans, null)", () => {
    const out = render(
      [{ n: 42, b: true, x: null, s: "hi" }],
      { format: "table" },
    );
    const lines = out.split("\n");
    expect(lines[0]).toBe("n   b     x     s ");
    expect(lines[2]).toBe("42  true  null  hi");
  });

  it("renders (no rows) for empty arrays", () => {
    expect(render([], { format: "table" })).toBe("(no rows)");
  });
});

describe("render — table (single object)", () => {
  it("flattens nested objects with dot-notation field paths", () => {
    const out = render(
      {
        vault: { name: "personal-vault", path: "/x/y" },
        plugin: { version: "1.0.1" },
      },
      { format: "table" },
    );
    const lines = out.split("\n");
    expect(lines[0]).toBe("field           value         ");
    expect(lines[1]).toBe("-------------   --------------");
    expect(lines[2]).toBe("vault.name      personal-vault");
    expect(lines[3]).toBe("vault.path      /x/y          ");
    expect(lines[4]).toBe("plugin.version  1.0.1         ");
  });

  it("renders (empty) for empty objects", () => {
    expect(render({}, { format: "table" })).toBe("(empty)");
  });

  it("renders scalars as their string form", () => {
    expect(render(42, { format: "table" })).toBe("42");
    expect(render("hello", { format: "table" })).toBe("hello");
  });
});
```

- [ ] **Step 3: Run tests, verify they fail**

```sh
cd cli && bun test tests/format.test.ts
```

Expected: `Cannot find module '../src/format.ts'`.

- [ ] **Step 4: Implement `cli/src/format.ts`**

```ts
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
```

- [ ] **Step 5: Run tests, verify they pass**

```sh
cd cli && bun test tests/format.test.ts
```

Expected: `9 pass, 0 fail` (2 `render — json` + 4 `render — table (array of objects)` + 3 `render — table (single object)`).

- [ ] **Step 6: Re-run full test suite to confirm no regression**

```sh
cd cli && bun run typecheck && bun test
```

Expected: typecheck exit 0, `39 pass, 0 fail` (30 prior + 9 new).

- [ ] **Step 7: Commit**

```sh
git add cli/src/format.ts cli/tests/format.test.ts cli/src/types.ts
git commit -m "feat(cli): add pure format module with json + table renderers"
```

---

## Task 2: Wire `--output` global + migrate all commands

**Files:**
- Modify: `cli/src/main.ts` (declare `--output` global with default `"json"`)
- Modify: `cli/src/commands/vault.ts` (route both actions through `render`)
- Modify: `cli/src/commands/entry.ts` (route all 6 actions through `render` with shared `ENTRY_COLUMNS`)
- Modify: `cli/src/output.ts` (delete the file; its only export `renderError` moves to `format.ts`)
- Modify: `cli/src/format.ts` (absorb `renderError` from `output.ts`)

`renderError` for stderr error envelopes is unchanged behavior (always single-line JSON per spec §6.1). It logically belongs alongside `renderJson` in `format.ts`. Move it there and delete `output.ts` so we end up with one rendering module instead of two.

- [ ] **Step 1: Move `renderError` from `output.ts` to `format.ts`**

Open `cli/src/format.ts` and append `renderError` at the end:

```ts
import { CliError } from "./errors.ts";

export function renderError(err: unknown): string {
  if (err instanceof CliError) {
    const envelope: Record<string, unknown> = { error: err.message, code: err.code };
    if (err.details) envelope.details = err.details;
    return JSON.stringify(envelope);
  }
  const message = err instanceof Error ? err.message : String(err);
  return JSON.stringify({ error: message, code: "RUNTIME" });
}
```

Add `import { CliError } from "./errors.ts";` at the top of `format.ts` if not already present.

- [ ] **Step 2: Move the `renderError` test from `output.test.ts` to `format.test.ts`**

Move (don't duplicate) the existing `describe("renderError", ...)` block from `cli/tests/output.test.ts` into `cli/tests/format.test.ts`. Update the import in `format.test.ts` to include `renderError`:

```ts
import { render, renderError } from "../src/format.ts";
import { CliError } from "../src/errors.ts";
```

The `renderJson` test cases in `output.test.ts` are subsumed by the new `render — json` block in `format.test.ts` (Task 1 Step 2). Delete those too.

After this step, `cli/tests/output.test.ts` should be empty — delete the whole file.

- [ ] **Step 3: Delete `cli/src/output.ts`**

```sh
rm cli/src/output.ts cli/tests/output.test.ts
```

Update every import that previously read `from "../output.ts"` (or `from "./output.ts"`) to point at `../format.ts` / `./format.ts`. Affected callers in the existing codebase:
- `cli/src/main.ts` imports `renderError` from `./output.ts` — update to `./format.ts`.
- `cli/src/commands/vault.ts` imports `renderJson` from `../output.ts` — update to `../format.ts`.
- `cli/src/commands/entry.ts` imports `renderJson` from `../output.ts` — update to `../format.ts`.

- [ ] **Step 4: Declare `--output` as a global program option in `cli/src/main.ts`**

Find the existing program builder:

```ts
program
  .name("wdttg-obsidian")
  .description("CLI companion to the Where Did The Time Go Obsidian plugin")
  .version(pkg.version, "-V, --version")
  .option("--vault <name>", "vault name (overrides WDTTG_VAULT)")
  .option("--verbose", "log eval timings to stderr")
  .exitOverride()
  .configureOutput({ writeErr: () => {} });
```

Insert one new `.option(...)` call between the existing `--verbose` and `.exitOverride()`:

```ts
  .option("--output <fmt>", "output format: json (default) or table", "json")
```

Result:

```ts
program
  .name("wdttg-obsidian")
  .description("CLI companion to the Where Did The Time Go Obsidian plugin")
  .version(pkg.version, "-V, --version")
  .option("--vault <name>", "vault name (overrides WDTTG_VAULT)")
  .option("--verbose", "log eval timings to stderr")
  .option("--output <fmt>", "output format: json (default) or table", "json")
  .exitOverride()
  .configureOutput({ writeErr: () => {} });
```

- [ ] **Step 5: Migrate `cli/src/commands/vault.ts` actions to use `render`**

In `cli/src/commands/vault.ts`:

Change the import line:
```ts
import { renderJson } from "../output.ts";
```
to:
```ts
import { render } from "../format.ts";
```

Inside the `vault list` action, replace:
```ts
process.stdout.write(renderJson(vaults) + "\n");
```
with:
```ts
process.stdout.write(render(vaults, { format: globals.output ?? "json" }) + "\n");
```

Inside the `vault status` action, replace:
```ts
process.stdout.write(renderJson(result) + "\n");
```
with:
```ts
process.stdout.write(render(result, { format: opts.output ?? "json" }) + "\n");
```

(`globals` and `opts` here are the same `cmd.optsWithGlobals() as GlobalOpts` shape, just named differently in the two actions per Phase B Task 1.)

- [ ] **Step 6: Migrate `cli/src/commands/entry.ts` actions to use `render`**

In `cli/src/commands/entry.ts`:

Change the import line:
```ts
import { renderJson } from "../output.ts";
```
to:
```ts
import { render } from "../format.ts";
```

Add a shared columns constant near the top of the file (above `registerEntryCommand`):

```ts
const ENTRY_COLUMNS = [
  "date",
  "start",
  "end",
  "durationMinutes",
  "client",
  "project",
  "activity",
  "description",
];
```

For each of the six subcommand actions (`list`, `get`, `add`, `update`, `delete`, `now`), replace:

```ts
process.stdout.write(renderJson(<varname>) + "\n");
```

with the format-aware equivalent. Specifically:

- `entry list` action — `entries` is an array of TimeEntry. Use `ENTRY_COLUMNS`:
  ```ts
  process.stdout.write(render(entries, { format: opts.output ?? "json", columns: ENTRY_COLUMNS }) + "\n");
  ```

- `entry get`, `entry add`, `entry update`, `entry now` actions — `entry`, `created`, `updated`, `created` are single TimeEntry objects. **Wrap in an array** so table output uses the entry-row layout, not the field=value flatten:
  ```ts
  process.stdout.write(render([entry], { format: opts.output ?? "json", columns: ENTRY_COLUMNS }) + "\n");
  ```
  ```ts
  process.stdout.write(render([created], { format: opts.output ?? "json", columns: ENTRY_COLUMNS }) + "\n");
  ```
  ```ts
  process.stdout.write(render([updated], { format: opts.output ?? "json", columns: ENTRY_COLUMNS }) + "\n");
  ```

  For `entry add` and `entry now` the variable is also named `created`; same pattern.

  **JSON output shape is preserved by the array-wrapping change** because `JSON.stringify` of a 1-element array isn't the same as JSON.stringify of an object. To keep JSON output backward-compatible (single object on success), pass the wrapping conditionally:

  ```ts
  const format = opts.output ?? "json";
  const payload = format === "table" ? [entry] : entry;
  process.stdout.write(render(payload, { format, columns: ENTRY_COLUMNS }) + "\n");
  ```

  Apply this pattern to `entry get`, `entry add`, `entry update`, `entry now`.

- `entry delete` action — `result` is `{deleted: {start, end}}`. Don't wrap; the flatten-to-field=value behavior is the right table for this. Keep:
  ```ts
  process.stdout.write(render(result, { format: opts.output ?? "json" }) + "\n");
  ```

- [ ] **Step 7: Type-check + tests**

```sh
cd cli && bun run typecheck && bun test
```

Expected: typecheck exit 0, `37 pass, 0 fail`. (Before Task 2: 39. After Task 2: -6 from deleting `output.test.ts` + 4 from moving `renderError` tests into `format.test.ts` = 37 net. The 2 direct-`renderJson` tests are dropped because the new `render(...,{format:"json"})` block in `format.test.ts` covers the same behavior via the public dispatcher.)

- [ ] **Step 8: Live smoke — `--output table` on every command**

These commands don't mutate state, so they're safe to run repeatedly:

```sh
cd cli && bun run src/main.ts vault list --output table
cd cli && bun run src/main.ts --vault personal-vault vault status --output table
cd cli && bun run src/main.ts --vault personal-vault entry list --today --output table
cd cli && bun run src/main.ts --vault personal-vault entry list --month 2026-01 --output table
```

Expected: each prints a human-readable table to stdout with the right columns. `entry list --month 2026-01` should show 8 entry-row columns (date, start, end, durationMinutes, client, project, activity, description).

Also verify the default is still JSON:

```sh
cd cli && bun run src/main.ts vault list
```

Expected: same pretty-JSON output as Phase B.

- [ ] **Step 9: Commit**

```sh
git add cli/src/main.ts cli/src/format.ts cli/src/commands/vault.ts \
  cli/src/commands/entry.ts cli/tests/format.test.ts
git add -u cli/src/output.ts cli/tests/output.test.ts
git commit -m "feat(cli): add --output table to all subcommands"
```

(The `git add -u` line picks up the deletions of the old `output.ts` and `output.test.ts`.)

---

## Task 3: Version bump + binary rebuild + acceptance

**Files:**
- Modify: `cli/package.json`

- [ ] **Step 1: Bump version to 0.3.0**

In `cli/package.json`, change `"version": "0.2.0"` to `"version": "0.3.0"`.

- [ ] **Step 2: Rebuild the binary**

```sh
cd cli && bun run build
```

Expected: `dist/wdttg-obsidian-darwin-arm64` rebuilt and ad-hoc signed.

```sh
cd cli && ./dist/wdttg-obsidian-darwin-arm64 --version
```

Expected: `0.3.0` (read from package.json via the main.ts import).

- [ ] **Step 3: Acceptance matrix — every command, both formats**

Run from repo root:

| # | Command | Expectation |
|---|---|---|
| 1 | `cli/dist/wdttg-obsidian-darwin-arm64 --version` | `0.3.0`, exit 0 |
| 2 | `cli/dist/wdttg-obsidian-darwin-arm64 --help` | help includes `--output <fmt>` under Options, exit 0 |
| 3 | `cli/dist/wdttg-obsidian-darwin-arm64 vault list` | JSON array (default), exit 0 |
| 4 | `cli/dist/wdttg-obsidian-darwin-arm64 vault list --output table` | columnar table with `name` and `path` columns, exit 0 |
| 5 | `cli/dist/wdttg-obsidian-darwin-arm64 vault status --vault personal-vault` | JSON, exit 0 |
| 6 | `cli/dist/wdttg-obsidian-darwin-arm64 vault status --vault personal-vault --output table` | field=value table with `obsidian.running`, `vault.name`, `vault.path`, `plugin.id`, `plugin.version`, exit 0 |
| 7 | `cli/dist/wdttg-obsidian-darwin-arm64 entry list --vault personal-vault --month 2026-01` | JSON array, exit 0 |
| 8 | `cli/dist/wdttg-obsidian-darwin-arm64 entry list --vault personal-vault --month 2026-01 --output table` | 8-column table, exit 0 |
| 9 | `cli/dist/wdttg-obsidian-darwin-arm64 entry list --vault personal-vault --today --output table` | header + dash line + either `(no rows)` body or one+ entry rows, exit 0 |
| 10 | `cli/dist/wdttg-obsidian-darwin-arm64 entry list --vault personal-vault --month bogus --output table; echo exit=$?` | USAGE envelope on stderr (still JSON), exit 2 — confirms errors stay machine-parseable per spec §6.1 |
| 11 | `cli/dist/wdttg-obsidian-darwin-arm64 --output table vault list` | global flag on left also works — same table as row 4 |

For row 10, the key invariant: **stderr error envelopes are always JSON**, even when `--output table` is in effect. The `--output` flag is for SUCCESS payloads on stdout; errors stay structured for downstream tooling.

If any row fails, capture the actual output and either fix or report BLOCKED.

- [ ] **Step 4: Commit the version bump and any acceptance fixes**

```sh
git add cli/package.json
git commit -m "chore(cli): bump version to 0.3.0"
```

(If acceptance Step 3 surfaced any fixes, commit those separately first with a `fix(cli):` message, then run the acceptance matrix again.)

---

## What's NOT in this plan (so the executor doesn't go off-script)

- YAML and CSV output formats — deferred indefinitely.
- Per-command column customization beyond the shared `ENTRY_COLUMNS` constant — defer until someone asks.
- Error envelope formatting under `--output table` — errors stay JSON-on-stderr regardless of `--output` (spec §6.1).
- A separate `--header/--no-header` toggle, max-width truncation, ANSI coloring — all YAGNI for v1.
- Width-cap on long values (e.g., a 200-char `description`) — defer; if it becomes painful, a `--output table --truncate 60` flag is the right shape.
- Settings CRUD (clients/projects/activities) — deferred until the plugin exposes proper mutation methods.
- Reports — deferred indefinitely (user-confirmed not needed in the CLI).
