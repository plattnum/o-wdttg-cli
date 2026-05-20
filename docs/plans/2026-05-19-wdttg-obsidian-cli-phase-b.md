# wdttg-obsidian CLI — Phase B Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Extend the `wdttg-obsidian` CLI with entry writes (`entry add`, `entry update`, `entry delete`, `entry now`), plus the global-flag refactor recommended by the Phase A final review.

**Architecture:** Each write command composes an eval payload that calls `dm.createEntry` / `dm.updateEntry` / `dm.deleteEntry`. Overlap and validation errors from the plugin flow through the existing `classifyPluginErrorMessage` chain into proper exit codes (3 OVERLAP, 2 USAGE, etc.). Update / delete / now use identity lookup via `startDateTime`/`endDateTime` Date timestamps (NOT the HH:mm-only `start`/`end` string fields — see §4.3 of the design spec).

**Tech Stack:** Bun 1.3+, TypeScript, `commander`, `bun:test`. Same as Phase A. No new dependencies.

**Reference design:** [`docs/superpowers/specs/2026-05-19-wdttg-obsidian-cli-design.md`](../specs/2026-05-19-wdttg-obsidian-cli-design.md). Phase B == commits B1+B2+B3 in §13 of that spec, plus the global-flag refactor and the validators extraction recommended in the Phase A holistic review.

**Branch:** `feat/wdttg-obsidian-cli` (stacked on top of Phase A). Latest Phase A tip: `061cfd1`.

**Scope boundaries:**
- All write paths flow through plugin methods — the CLI never touches `data.json` or `TimeTracking/*.md` directly.
- No new build targets in Phase B — still darwin-arm64 only. Phase D adds the cross-platform matrix.
- No formatter changes — still JSON-only output. Phase C adds `--output table|yaml|csv`.
- No client/project/activity CRUD here — Phase C.
- No reports — Phase C.

---

## Files this plan creates or modifies

| Path | Change | Responsibility |
|---|---|---|
| `cli/src/main.ts` | modify | Promote `--vault` and `--verbose` to top-level options. Subcommands read them via `cmd.optsWithGlobals()`. |
| `cli/src/commands/vault.ts` | modify | Remove `--vault`/`--verbose` declarations from subcommands; read from globals. Wire `--verbose` into `vault list` timing. |
| `cli/src/commands/entry.ts` | modify | Remove `--vault`/`--verbose` declarations from subcommands; read from globals. Add `add`, `update`, `delete`, `now` subcommands. Move regex constants out (to `validators.ts`). |
| `cli/src/validators.ts` | **create** | `MONTH_RE`, `DATE_RE`, `DATETIME_RE` + `assertMonth`, `assertDate`, `assertDateTime` throwing `CliError("...", "USAGE")` on bad input. |
| `cli/tests/validators.test.ts` | **create** | Unit tests for the validator helpers. |
| `docs/superpowers/specs/2026-05-19-wdttg-obsidian-cli-design.md` | modify | Task 4 of this plan fixes the §7.4 doc drift (the spec's `entry update` example uses string identity, which would be wrong; align with §4.3). |
| `docs/superpowers/plans/2026-05-19-wdttg-obsidian-cli-phase-a.md` | modify | Task 1 of this plan ticks the Task 9 acceptance checkboxes and corrects the stale test count (was 14, actual 21). |

No plugin-side changes in Phase B. `dataManager.addClient` / `updateClient` / `deleteClient` are deferred to Phase C per design spec §14 #12.

---

## Task 1: Promote `--vault` and `--verbose` to global flags

**Files:**
- Modify: `cli/src/main.ts`
- Modify: `cli/src/commands/vault.ts`
- Modify: `cli/src/commands/entry.ts`
- Modify: `docs/superpowers/plans/2026-05-19-wdttg-obsidian-cli-phase-a.md` (acceptance checkboxes + test count)

The Phase A final reviewer flagged that `--vault` and `--verbose` are declared on every leaf subcommand individually — Phase B is about to add four more commands that each need both flags, which would multiply the duplication. Spec §5.2 already documents both as global. This task migrates them to `program`-level options that subcommands read via `cmd.optsWithGlobals()`.

After this refactor, `wdttg-obsidian --vault X vault status` works (it didn't before — `--vault` was only accepted after the subcommand). Both forms keep working: `wdttg-obsidian vault status --vault X` still passes through commander's option-inheritance.

- [x] **Step 1: Modify `cli/src/main.ts` to declare globals**

Replace the entire file with:

```ts
#!/usr/bin/env bun
import { Command, CommanderError } from "commander";
import { CliError, exitCodeFor, type ErrorCode } from "./errors.ts";
import { renderError } from "./output.ts";
import { registerVaultCommand } from "./commands/vault.ts";
import { registerEntryCommand } from "./commands/entry.ts";

const program = new Command();
program
  .name("wdttg-obsidian")
  .description("CLI companion to the Where Did The Time Go Obsidian plugin")
  .version("0.2.0", "-V, --version")
  .option("--vault <name>", "vault name (overrides WDTTG_VAULT)")
  .option("--verbose", "log eval timings to stderr")
  .exitOverride()
  .configureOutput({ writeErr: () => {} });

registerVaultCommand(program);
registerEntryCommand(program);

program.parseAsync(process.argv).catch((err: unknown) => {
  if (err instanceof CommanderError) {
    if (
      err.code === "commander.helpDisplayed" ||
      err.code === "commander.help" ||
      err.code === "commander.version"
    ) {
      process.exit(0);
    }
    const cliErr = new CliError(err.message, "USAGE");
    process.stderr.write(renderError(cliErr) + "\n");
    process.exit(exitCodeFor("USAGE"));
  }

  process.stderr.write(renderError(err) + "\n");
  const code: ErrorCode = err instanceof CliError ? err.code : "RUNTIME";
  process.exit(exitCodeFor(code));
});
```

Two changes vs Phase A: version bumped to `0.2.0` (Phase B starts a new minor), and `.option("--vault <name>", ...)` + `.option("--verbose", ...)` added to the program builder. The error handler is unchanged.

- [x] **Step 2: Modify `cli/src/commands/vault.ts` — remove per-subcommand `--vault`/`--verbose`, read globals**

Find the existing `registerVaultCommand` function and replace its body with this version. Only the `.option(...)` lines on each subcommand and the `.action(...)` signatures change.

Replace:

```ts
export function registerVaultCommand(program: Command): void {
  const vault = program.command("vault").description("Vault and plugin status");

  vault
    .command("list")
    .description("List vaults known to Obsidian")
    .action(async () => {
      const vaults = await listKnownVaults();
      process.stdout.write(renderJson(vaults) + "\n");
    });

  vault
    .command("status")
    .description("Check Obsidian + plugin reachability for the targeted vault")
    .option("--vault <name>", "vault name (overrides WDTTG_VAULT)")
    .option("--verbose", "log eval timings to stderr")
    .action(async (opts: { vault?: string; verbose?: boolean }) => {
```

With:

```ts
interface GlobalOpts {
  vault?: string;
  verbose?: boolean;
}

export function registerVaultCommand(program: Command): void {
  const vault = program.command("vault").description("Vault and plugin status");

  vault
    .command("list")
    .description("List vaults known to Obsidian")
    .action(async (_localOpts, cmd) => {
      const globals = cmd.optsWithGlobals() as GlobalOpts;
      const t0 = performance.now();
      const vaults = await listKnownVaults();
      if (globals.verbose) {
        console.error(`[verbose] obsidian vaults verbose took ${Math.round(performance.now() - t0)}ms`);
      }
      process.stdout.write(renderJson(vaults) + "\n");
    });

  vault
    .command("status")
    .description("Check Obsidian + plugin reachability for the targeted vault")
    .action(async (_localOpts, cmd) => {
      const opts = cmd.optsWithGlobals() as GlobalOpts;
```

(Replace inside the `status` action body's references to `opts.vault` and `opts.verbose` accordingly — they continue to work since the new `opts` has the same shape.)

- [x] **Step 3: Modify `cli/src/commands/entry.ts` — same pattern**

For `entry list`: replace the long chain `.option("--vault <name>", ...).option("--month ...).action(async (opts: ListOpts) => {...})` with:

```ts
  entry
    .command("list")
    .description("List time entries")
    .option("--month <YYYY-MM>", "list a whole month")
    .option("--from <YYYY-MM-DD>", "range start (requires --to)")
    .option("--to <YYYY-MM-DD>", "range end (requires --from)")
    .option("--today", "today only (default if no other selector)")
    .option("--client <id>", "filter by client id")
    .option("--project <id>", "filter by project id")
    .option("--activity <id>", "filter by activity id")
    .action(async (_localOpts, cmd) => {
      const opts = cmd.optsWithGlobals() as ListOpts;
      validateListOpts(opts);
      const vault = resolveVault(opts.vault);
      const script = buildListScript(opts);
      const entries = await evalInObsidian<TimeEntry[]>(script, {
        vault,
        verbose: opts.verbose,
      });
      process.stdout.write(renderJson(entries) + "\n");
    });
```

The `ListOpts` interface already has `vault?` and `verbose?` — no shape change needed.

For `entry get`: same migration:

```ts
  entry
    .command("get")
    .description("Get a single entry by (start, end) identity")
    .requiredOption("--start <YYYY-MM-DD HH:mm>", "entry start datetime")
    .requiredOption("--end <YYYY-MM-DD HH:mm>", "entry end datetime")
    .action(async (_localOpts, cmd) => {
      const opts = cmd.optsWithGlobals() as GetOpts;
      if (!DATETIME_RE.test(opts.start)) {
        // ...unchanged body
```

Remove the `.option("--vault <name>", ...)` and `.option("--verbose", ...)` from BOTH subcommands.

- [x] **Step 4: Tick the Task 9 checkboxes and fix test count in the Phase A plan doc**

In `docs/superpowers/plans/2026-05-19-wdttg-obsidian-cli-phase-a.md`:

Find:
```
- [x] **Step 1: Run the full test suite**
```
in Task 9 and replace all four `- [x]` checkboxes in Task 9 with `- [x]`.

Find:
```
Expected: all tests pass. 14 tests total across `errors.test.ts` (4), `output.test.ts` (4), and `eval.test.ts` (6).
```

Replace with:
```
Expected: 21 tests pass / 0 fail across `errors.test.ts` (4), `output.test.ts` (6 — includes the details-omitted/non-Error coverage follow-up), and `eval.test.ts` (11 — includes the extracted-classifier coverage follow-up).
```

- [x] **Step 5: Type-check + run tests**

```sh
cd cli && bun run typecheck && bun test
```

Expected: typecheck exit 0, `21 pass, 0 fail`.

- [x] **Step 6: Smoke that global flag works on both sides of the subcommand**

```sh
cd cli && bun run src/main.ts --vault personal-vault vault status
cd cli && bun run src/main.ts vault status --vault personal-vault
```

Both should produce identical JSON (success envelope with `plugin.version`).

```sh
cd cli && bun run src/main.ts --verbose --vault personal-vault entry list --today
```

Expected: `[]` (or entries if any) on stdout, `[verbose] obsidian eval took XXXms` on stderr.

- [x] **Step 7: Commit**

```sh
git add cli/src/main.ts cli/src/commands/vault.ts cli/src/commands/entry.ts \
  docs/superpowers/plans/2026-05-19-wdttg-obsidian-cli-phase-a.md
git commit -m "refactor(cli): promote --vault and --verbose to global flags"
```

---

## Task 2: Extract datetime validators (TDD)

**Files:**
- Create: `cli/src/validators.ts`
- Create: `cli/tests/validators.test.ts`
- Modify: `cli/src/commands/entry.ts` (replace inline regex constants with imports)

The regex constants and per-flag validation are about to be reused by `entry add` / `update` / `delete` / `now`. Extract before the duplication ships.

- [x] **Step 1: Write the failing tests in `cli/tests/validators.test.ts`**

```ts
import { describe, expect, it } from "bun:test";
import { CliError } from "../src/errors.ts";
import {
  MONTH_RE,
  DATE_RE,
  DATETIME_RE,
  assertMonth,
  assertDate,
  assertDateTime,
} from "../src/validators.ts";

describe("regex constants", () => {
  it("MONTH_RE matches YYYY-MM only", () => {
    expect(MONTH_RE.test("2026-01")).toBe(true);
    expect(MONTH_RE.test("2026-1")).toBe(false);
    expect(MONTH_RE.test("2026-01-15")).toBe(false);
    expect(MONTH_RE.test("bogus")).toBe(false);
  });

  it("DATE_RE matches YYYY-MM-DD only", () => {
    expect(DATE_RE.test("2026-01-15")).toBe(true);
    expect(DATE_RE.test("2026-01-15 06:15")).toBe(false);
    expect(DATE_RE.test("2026-1-15")).toBe(false);
  });

  it("DATETIME_RE matches \"YYYY-MM-DD HH:mm\" only", () => {
    expect(DATETIME_RE.test("2026-01-15 06:15")).toBe(true);
    expect(DATETIME_RE.test("2026-01-15T06:15")).toBe(false);
    expect(DATETIME_RE.test("2026-01-15 6:15")).toBe(false);
    expect(DATETIME_RE.test("2026-01-15")).toBe(false);
  });
});

describe("assertMonth", () => {
  it("returns silently for valid YYYY-MM", () => {
    expect(() => assertMonth("2026-01", "--month")).not.toThrow();
  });

  it("throws USAGE CliError on bad format with the flag name", () => {
    try {
      assertMonth("bogus", "--month");
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(CliError);
      expect((err as CliError).code).toBe("USAGE");
      expect((err as CliError).message).toContain("--month");
      expect((err as CliError).message).toContain("bogus");
    }
  });
});

describe("assertDate", () => {
  it("returns silently for valid YYYY-MM-DD", () => {
    expect(() => assertDate("2026-01-15", "--from")).not.toThrow();
  });

  it("throws USAGE CliError on bad format", () => {
    expect(() => assertDate("2026/01/15", "--from")).toThrow(CliError);
  });
});

describe("assertDateTime", () => {
  it("returns silently for valid \"YYYY-MM-DD HH:mm\"", () => {
    expect(() => assertDateTime("2026-01-15 06:15", "--start")).not.toThrow();
  });

  it("throws USAGE CliError on bad format", () => {
    try {
      assertDateTime("2026-01-15", "--start");
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(CliError);
      expect((err as CliError).code).toBe("USAGE");
      expect((err as CliError).message).toContain("--start");
    }
  });
});
```

- [x] **Step 2: Run tests, verify they fail**

```sh
cd cli && bun test tests/validators.test.ts
```

Expected: module-not-found error.

- [x] **Step 3: Implement `cli/src/validators.ts`**

```ts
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
```

- [x] **Step 4: Run tests, verify they pass**

```sh
cd cli && bun test tests/validators.test.ts
```

Expected: `9 pass, 0 fail` (3 regex-constant + 2 assertMonth + 2 assertDate + 2 assertDateTime).

- [x] **Step 5: Migrate `cli/src/commands/entry.ts` to use the new module**

At the top of `cli/src/commands/entry.ts`, change the imports to add:

```ts
import { MONTH_RE, DATE_RE, DATETIME_RE, assertDateTime } from "../validators.ts";
```

Then delete the three local `const MONTH_RE = ...`, `const DATE_RE = ...`, `const DATETIME_RE = ...` declarations (currently appearing right after the interface definitions). The two existing in-line checks in `validateListOpts` and the `entry get` action keep their existing `MONTH_RE.test(...)` / `DATETIME_RE.test(...)` form — they now read the constants from the module.

- [x] **Step 6: Re-run full test suite**

```sh
cd cli && bun run typecheck && bun test
```

Expected: typecheck exit 0, `30 pass, 0 fail` (21 prior + 9 validators).

- [x] **Step 7: Commit**

```sh
git add cli/src/validators.ts cli/tests/validators.test.ts cli/src/commands/entry.ts
git commit -m "refactor(cli): extract datetime validators into shared module"
```

---

## Task 3: `entry add` subcommand

**Files:**
- Modify: `cli/src/commands/entry.ts` (add the `add` subcommand inside `registerEntryCommand`)

`entry add` writes a new time entry via `dm.createEntry`. The plugin throws `Entry overlaps with an existing time entry` on conflict → classifier maps to `OVERLAP` → exit 3. Bad datetime → plugin throws `Invalid datetime format...` → classifier maps to `USAGE` → exit 2.

The `date` field of the new `TimeEntry` is derived from `--start.substring(0, 10)` — the plugin checks that derived date and the `start` datetime are consistent.

- [x] **Step 1: Add `entry add` to `registerEntryCommand` in `cli/src/commands/entry.ts`**

After the existing `entry get` block (still inside `registerEntryCommand`), add:

```ts
  entry
    .command("add")
    .description("Add a new time entry")
    .requiredOption("--start <YYYY-MM-DD HH:mm>", "entry start datetime")
    .requiredOption("--end <YYYY-MM-DD HH:mm>", "entry end datetime")
    .requiredOption("--client <id>", "client id (required by the plugin)")
    .option("--project <id>", "project id")
    .option("--activity <id>", "activity id")
    .option("--description <text>", "free text description", "")
    .option("--linked-note <wikilink>", "optional [[wikilink]] to a related note", "")
    .action(async (_localOpts, cmd) => {
      const opts = cmd.optsWithGlobals() as AddOpts;
      assertDateTime(opts.start, "--start");
      assertDateTime(opts.end, "--end");
      const vault = resolveVault(opts.vault);
      const date = opts.start.substring(0, 10);
      const script = `
        return await dm.createEntry({
          date: ${JSON.stringify(date)},
          start: ${JSON.stringify(opts.start)},
          end: ${JSON.stringify(opts.end)},
          client: ${JSON.stringify(opts.client)},
          project: ${JSON.stringify(opts.project ?? "")},
          activity: ${JSON.stringify(opts.activity ?? "")},
          description: ${JSON.stringify(opts.description ?? "")},
          linkedNote: ${JSON.stringify(opts.linkedNote ?? "")}
        });
      `;
      const created = await evalInObsidian<TimeEntry>(script, {
        vault,
        verbose: opts.verbose,
      });
      process.stdout.write(renderJson(created) + "\n");
    });
```

At the top of the file, alongside `interface ListOpts` and `interface GetOpts`, add:

```ts
interface AddOpts extends GlobalOpts {
  start: string;
  end: string;
  client: string;
  project?: string;
  activity?: string;
  description?: string;
  linkedNote?: string;
}
```

(`GlobalOpts` is already imported from `../types.ts` in the existing imports as of Task 1's polish commit — no new import line needed.)

- [x] **Step 2: Type-check**

```sh
cd cli && bun run typecheck
```

Expected: exit 0.

- [x] **Step 3: Run tests** (no test changes; must remain green)

```sh
cd cli && bun test
```

Expected: 30 pass / 0 fail.

- [x] **Step 4: Smoke happy path — add a real entry to a test month**

Pick a month/day in `personal-vault` (or the in-repo dev vault) that has a known empty window. For example, if your vault has no entries on 2024-06-15:

```sh
cd cli && bun run src/main.ts --vault personal-vault entry add \
  --start "2024-06-15 14:00" --end "2024-06-15 14:30" \
  --client personal \
  --description "phase-b smoke test"
```

Expected: JSON returns the full new entry (with computed `startDateTime`, `endDateTime`, `durationMinutes`, etc.), exit 0.

Verify it was actually written:

```sh
cd cli && bun run src/main.ts --vault personal-vault entry list \
  --from 2024-06-15 --to 2024-06-15
```

Expected: the new entry appears in the listing.

Clean up the test entry (you can't delete it yet — that's Task 5 — so use the Obsidian UI or just leave it).

- [x] **Step 5: Smoke overlap → exit 3**

Try to add an overlapping entry on the same window:

```sh
cd cli && bun run src/main.ts --vault personal-vault entry add \
  --start "2024-06-15 14:15" --end "2024-06-15 14:45" \
  --client personal \
  --description "should overlap"; echo "exit=$?"
```

Expected: stderr `{"error":"Entry overlaps with an existing time entry","code":"OVERLAP"}`, exit 3.

- [x] **Step 6: Smoke missing client → commander USAGE**

```sh
cd cli && bun run src/main.ts --vault personal-vault entry add \
  --start "2024-06-15 14:00" --end "2024-06-15 14:30"; echo "exit=$?"
```

Expected: stderr USAGE envelope mentioning `--client`, exit 2.

- [x] **Step 7: Smoke bad datetime → exit 2**

```sh
cd cli && bun run src/main.ts --vault personal-vault entry add \
  --start "yesterday" --end "2024-06-15 14:30" --client personal; echo "exit=$?"
```

Expected: stderr `{"error":"--start must be \"YYYY-MM-DD HH:mm\" (got \"yesterday\")","code":"USAGE"}`, exit 2.

- [x] **Step 8: Commit**

```sh
git add cli/src/commands/entry.ts
git commit -m "feat(cli): add entry add subcommand"
```

---

## Task 4: `entry update` subcommand + spec §7.4 doc fix

**Files:**
- Modify: `cli/src/commands/entry.ts`
- Modify: `docs/superpowers/specs/2026-05-19-wdttg-obsidian-cli-design.md`

The plugin's `updateEntry(oldEntry, partial)` requires the full `oldEntry` object. The CLI script first loads entries for the day, finds the matching one by `(startDateTime, endDateTime)` Date-timestamp identity (NOT string identity — `start`/`end` are HH:mm-only on read per spec §4.3), then calls `updateEntry` with a partial built from `--new-start`/`--new-end`/`--client`/`--project`/`--activity`/`--description`/`--linked-note`.

This task ALSO fixes the spec §7.4 doc drift the Phase A final reviewer caught: the spec example uses string identity, which would break for cross-midnight entries. Updating it to match the actual implementation pattern (timestamp identity).

- [x] **Step 1: Update spec §7.4 to use timestamp identity**

In `docs/superpowers/specs/2026-05-19-wdttg-obsidian-cli-design.md`, find the `### 7.4 Example: `entry update`` section. Replace its code block with:

````
```ts
const data = await evalInObsidian<TimeEntry>(`
  const startStr = ${JSON.stringify(args.start)};
  const endStr   = ${JSON.stringify(args.end)};
  const targetStart = new Date(startStr.replace(" ", "T"));
  const targetEnd   = new Date(endStr.replace(" ", "T"));
  const date  = startStr.substring(0, 10);
  const onDate = await dm.loadEntriesForDate(new Date(date + "T00:00:00"));
  const old = onDate.find(e =>
    e.startDateTime && e.endDateTime &&
    new Date(e.startDateTime).getTime() === targetStart.getTime() &&
    new Date(e.endDateTime).getTime()   === targetEnd.getTime()
  );
  if (!old) throw new Error("Entry not found: " + startStr + " to " + endStr);
  const partial = ${JSON.stringify(buildPartial(args))};
  return await dm.updateEntry(old, partial);
`, vault);
```

Identity is the `(startDateTime, endDateTime)` Date timestamp pair, not the `start`/`end` string fields. The plugin returns `start`/`end` as `HH:mm` only on read (see §4.3), so string comparison would fail for any entry whose date isn't in the user-supplied lookup query.
````

- [x] **Step 2: Add `entry update` to `registerEntryCommand` in `cli/src/commands/entry.ts`**

After the new `entry add` block (still inside `registerEntryCommand`), add:

```ts
  entry
    .command("update")
    .description("Update an existing entry, identified by (--start, --end)")
    .requiredOption("--start <YYYY-MM-DD HH:mm>", "identity: entry start datetime")
    .requiredOption("--end <YYYY-MM-DD HH:mm>", "identity: entry end datetime")
    .option("--new-start <YYYY-MM-DD HH:mm>", "new start datetime")
    .option("--new-end <YYYY-MM-DD HH:mm>", "new end datetime")
    .option("--client <id>", "new client id")
    .option("--project <id>", "new project id")
    .option("--activity <id>", "new activity id")
    .option("--description <text>", "new description")
    .option("--linked-note <wikilink>", "new linked-note wikilink")
    .action(async (_localOpts, cmd) => {
      const opts = cmd.optsWithGlobals() as UpdateOpts;
      assertDateTime(opts.start, "--start");
      assertDateTime(opts.end, "--end");
      if (opts.newStart !== undefined) assertDateTime(opts.newStart, "--new-start");
      if (opts.newEnd !== undefined) assertDateTime(opts.newEnd, "--new-end");

      const partial: Record<string, string> = {};
      if (opts.newStart !== undefined) partial.start = opts.newStart;
      if (opts.newEnd !== undefined) partial.end = opts.newEnd;
      if (opts.client !== undefined) partial.client = opts.client;
      if (opts.project !== undefined) partial.project = opts.project;
      if (opts.activity !== undefined) partial.activity = opts.activity;
      if (opts.description !== undefined) partial.description = opts.description;
      if (opts.linkedNote !== undefined) partial.linkedNote = opts.linkedNote;

      if (Object.keys(partial).length === 0) {
        throw new CliError(
          "pass at least one of --new-start, --new-end, --client, --project, --activity, --description, --linked-note",
          "USAGE",
        );
      }

      const vault = resolveVault(opts.vault);
      const script = `
        const startStr = ${JSON.stringify(opts.start)};
        const endStr   = ${JSON.stringify(opts.end)};
        const targetStart = new Date(startStr.replace(" ", "T"));
        const targetEnd   = new Date(endStr.replace(" ", "T"));
        const date  = startStr.substring(0, 10);
        const onDate = await dm.loadEntriesForDate(new Date(date + "T00:00:00"));
        const old = onDate.find(e =>
          e.startDateTime && e.endDateTime &&
          new Date(e.startDateTime).getTime() === targetStart.getTime() &&
          new Date(e.endDateTime).getTime()   === targetEnd.getTime()
        );
        if (!old) throw new Error("Entry not found: " + startStr + " to " + endStr);
        const partial = ${JSON.stringify(partial)};
        // The plugin's updateEntry merges old + partial and then calls
        // parseDateTime on the merged start/end. Because the plugin stores
        // start/end as HH:mm on read (spec §4.3), parseDateTime would fail
        // if we passed only one of start/end. Fill the missing side from
        // old.date + old.start/end so both fields are full datetimes.
        if (partial.start !== undefined && partial.end === undefined) {
          partial.end = old.date + " " + old.end;
        } else if (partial.end !== undefined && partial.start === undefined) {
          partial.start = old.date + " " + old.start;
        }
        return await dm.updateEntry(old, partial);
      `;
      const updated = await evalInObsidian<TimeEntry>(script, {
        vault,
        verbose: opts.verbose,
      });
      process.stdout.write(renderJson(updated) + "\n");
    });
```

At the top of the file (alongside `AddOpts`), add:

```ts
interface UpdateOpts extends GlobalOpts {
  start: string;
  end: string;
  newStart?: string;
  newEnd?: string;
  client?: string;
  project?: string;
  activity?: string;
  description?: string;
  linkedNote?: string;
}
```

Note: commander automatically camel-cases `--new-start` to `newStart` and `--linked-note` to `linkedNote`.

- [x] **Step 3: Type-check**

```sh
cd cli && bun run typecheck
```

Expected: exit 0.

- [x] **Step 4: Run tests**

```sh
cd cli && bun test
```

Expected: 30 pass / 0 fail.

- [x] **Step 5: Smoke update — change description on the entry created in Task 3**

```sh
cd cli && bun run src/main.ts --vault personal-vault entry update \
  --start "2024-06-15 14:00" --end "2024-06-15 14:30" \
  --description "phase-b smoke test, updated"
```

Expected: JSON of the updated entry with the new description, exit 0.

Verify:

```sh
cd cli && bun run src/main.ts --vault personal-vault entry get \
  --start "2024-06-15 14:00" --end "2024-06-15 14:30" | jq .description
```

Expected: `"phase-b smoke test, updated"`.

- [x] **Step 6: Smoke asymmetric update — update only `--new-end`**

This exercises the eval-side fill of the missing `start` from `oldEntry`. Without that fill, the plugin's `parseDateTime` would fail on the merged HH:mm-only `start`.

```sh
cd cli && bun run src/main.ts --vault personal-vault entry update \
  --start "2024-06-15 14:00" --end "2024-06-15 14:30" \
  --new-end "2024-06-15 14:45"
```

Expected: JSON of the updated entry with `end` showing `14:45` (HH:mm) and `durationMinutes: 45`, exit 0.

Verify and then restore for the next smoke:

```sh
cd cli && bun run src/main.ts --vault personal-vault entry update \
  --start "2024-06-15 14:00" --end "2024-06-15 14:45" \
  --new-end "2024-06-15 14:30"
```

- [x] **Step 7: Smoke "no fields to update" → USAGE**

```sh
cd cli && bun run src/main.ts --vault personal-vault entry update \
  --start "2024-06-15 14:00" --end "2024-06-15 14:30"; echo "exit=$?"
```

Expected: stderr USAGE envelope mentioning "pass at least one of", exit 2.

- [x] **Step 8: Smoke update with bogus identity → NOT_FOUND**

```sh
cd cli && bun run src/main.ts --vault personal-vault entry update \
  --start "1999-01-01 00:00" --end "1999-01-01 01:00" \
  --description "won't apply"; echo "exit=$?"
```

Expected: stderr `{"error":"Entry not found: 1999-01-01 00:00 to 1999-01-01 01:00","code":"NOT_FOUND"}`, exit 4.

- [x] **Step 9: Commit**

```sh
git add cli/src/commands/entry.ts \
  docs/superpowers/specs/2026-05-19-wdttg-obsidian-cli-design.md
git commit -m "feat(cli): add entry update subcommand + fix spec §7.4 identity pattern"
```

---

## Task 5: `entry delete` subcommand

**Files:**
- Modify: `cli/src/commands/entry.ts`

Identity lookup is identical to `entry update`. Calls `dm.deleteEntry(found)` instead.

- [x] **Step 1: Add `entry delete` to `registerEntryCommand`**

After the `entry update` block, add:

```ts
  entry
    .command("delete")
    .description("Delete an entry, identified by (--start, --end)")
    .requiredOption("--start <YYYY-MM-DD HH:mm>", "identity: entry start datetime")
    .requiredOption("--end <YYYY-MM-DD HH:mm>", "identity: entry end datetime")
    .action(async (_localOpts, cmd) => {
      const opts = cmd.optsWithGlobals() as DeleteOpts;
      assertDateTime(opts.start, "--start");
      assertDateTime(opts.end, "--end");
      const vault = resolveVault(opts.vault);
      const script = `
        const startStr = ${JSON.stringify(opts.start)};
        const endStr   = ${JSON.stringify(opts.end)};
        const targetStart = new Date(startStr.replace(" ", "T"));
        const targetEnd   = new Date(endStr.replace(" ", "T"));
        const date  = startStr.substring(0, 10);
        const onDate = await dm.loadEntriesForDate(new Date(date + "T00:00:00"));
        const old = onDate.find(e =>
          e.startDateTime && e.endDateTime &&
          new Date(e.startDateTime).getTime() === targetStart.getTime() &&
          new Date(e.endDateTime).getTime()   === targetEnd.getTime()
        );
        if (!old) throw new Error("Entry not found: " + startStr + " to " + endStr);
        await dm.deleteEntry(old);
        return { deleted: { start: startStr, end: endStr } };
      `;
      const result = await evalInObsidian<{ deleted: { start: string; end: string } }>(script, {
        vault,
        verbose: opts.verbose,
      });
      process.stdout.write(renderJson(result) + "\n");
    });
```

At the top (alongside `UpdateOpts`), add:

```ts
interface DeleteOpts extends GlobalOpts {
  start: string;
  end: string;
}
```

- [x] **Step 2: Type-check + tests**

```sh
cd cli && bun run typecheck && bun test
```

Expected: typecheck exit 0, 30 pass / 0 fail.

- [x] **Step 3: Smoke delete — remove the entry created in Task 3**

```sh
cd cli && bun run src/main.ts --vault personal-vault entry delete \
  --start "2024-06-15 14:00" --end "2024-06-15 14:30"
```

Expected: `{"deleted":{"start":"2024-06-15 14:00","end":"2024-06-15 14:30"}}` on stdout, exit 0.

Verify it's gone:

```sh
cd cli && bun run src/main.ts --vault personal-vault entry get \
  --start "2024-06-15 14:00" --end "2024-06-15 14:30"; echo "exit=$?"
```

Expected: NOT_FOUND envelope on stderr, exit 4.

- [x] **Step 4: Smoke delete with bogus identity → NOT_FOUND**

```sh
cd cli && bun run src/main.ts --vault personal-vault entry delete \
  --start "1999-01-01 00:00" --end "1999-01-01 01:00"; echo "exit=$?"
```

Expected: NOT_FOUND envelope, exit 4.

- [x] **Step 5: Commit**

```sh
git add cli/src/commands/entry.ts
git commit -m "feat(cli): add entry delete subcommand"
```

---

## Task 6: `entry now` convenience subcommand

**Files:**
- Modify: `cli/src/commands/entry.ts`

The user asks for an entry from "the end of the latest entry today → now". Semantics:

- `end = now`, rounded down to the nearest 5-minute boundary (so quick re-runs don't make 1-minute fragments).
- `start = endDateTime of the most recent entry on today's date that ends before `end`.
- If no such entry exists, throw `Entry not found: no prior entry today...` → NOT_FOUND, exit 4. The user can then use `entry add` with an explicit `--start`.
- If `start >= end` (the most recent entry ends in the future, somehow), throw `Invalid datetime: ...` → USAGE, exit 2.
- Other fields (`--client`, `--project`, `--activity`, `--description`) come from CLI flags.

- [x] **Step 1: Add `entry now` to `registerEntryCommand`**

After the `entry delete` block, add:

```ts
  entry
    .command("now")
    .description("Add an entry from the end of the latest entry today to now (rounded to 5min)")
    .requiredOption("--client <id>", "client id (required)")
    .option("--project <id>", "project id")
    .option("--activity <id>", "activity id")
    .option("--description <text>", "description", "")
    .option("--linked-note <wikilink>", "linked-note wikilink", "")
    .action(async (_localOpts, cmd) => {
      const opts = cmd.optsWithGlobals() as NowOpts;
      const vault = resolveVault(opts.vault);
      const script = `
        const now = new Date();
        now.setSeconds(0, 0);
        now.setMinutes(now.getMinutes() - (now.getMinutes() % 5));
        const yyyy = now.getFullYear();
        const mm = String(now.getMonth()+1).padStart(2,'0');
        const dd = String(now.getDate()).padStart(2,'0');
        const today = yyyy + "-" + mm + "-" + dd;
        const entries = await dm.loadEntriesForDate(new Date(today + "T00:00:00"));
        const sorted = entries.slice().sort((a, b) =>
          new Date(a.endDateTime).getTime() - new Date(b.endDateTime).getTime()
        );
        const last = sorted[sorted.length - 1];
        if (!last) {
          throw new Error("Entry not found: no prior entry today to roll from. Pass --start explicitly via 'entry add'.");
        }
        const startDate = new Date(last.endDateTime);
        if (startDate.getTime() >= now.getTime()) {
          throw new Error("Invalid datetime: most recent entry's end is at or after now; nothing to track.");
        }
        const fmt = (d) =>
          d.getFullYear() + "-" +
          String(d.getMonth()+1).padStart(2,'0') + "-" +
          String(d.getDate()).padStart(2,'0') + " " +
          String(d.getHours()).padStart(2,'0') + ":" +
          String(d.getMinutes()).padStart(2,'0');
        return await dm.createEntry({
          date: today,
          start: fmt(startDate),
          end: fmt(now),
          client: ${JSON.stringify(opts.client)},
          project: ${JSON.stringify(opts.project ?? "")},
          activity: ${JSON.stringify(opts.activity ?? "")},
          description: ${JSON.stringify(opts.description ?? "")},
          linkedNote: ${JSON.stringify(opts.linkedNote ?? "")}
        });
      `;
      const created = await evalInObsidian<TimeEntry>(script, {
        vault,
        verbose: opts.verbose,
      });
      process.stdout.write(renderJson(created) + "\n");
    });
```

At the top (alongside `DeleteOpts`), add:

```ts
interface NowOpts extends GlobalOpts {
  client: string;
  project?: string;
  activity?: string;
  description?: string;
  linkedNote?: string;
}
```

- [x] **Step 2: Type-check + tests**

```sh
cd cli && bun run typecheck && bun test
```

Expected: typecheck exit 0, 30 pass / 0 fail.

- [x] **Step 3: Smoke happy path**

In a vault that has at least one entry today (or first add one via `entry add`), run:

```sh
cd cli && bun run src/main.ts --vault personal-vault entry now --client personal --description "phase-b now smoke"
```

Expected: JSON of the new entry, exit 0. `start` should equal the previous latest entry's `end` (in HH:mm form), and `end` should be a 5-min-rounded "now".

Verify via `entry list --today`:

```sh
cd cli && bun run src/main.ts --vault personal-vault entry list --today | jq '.[-1]'
```

Expected: the new entry is the last in the list.

Clean up:

```sh
# Look up the new entry's start/end from the jq output, then delete it:
cd cli && bun run src/main.ts --vault personal-vault entry delete \
  --start "<that start>" --end "<that end>"
```

- [x] **Step 4: Smoke "no prior entry today" → NOT_FOUND**

Use a vault that has no entries today (`personal-vault` may or may not — if it does, use one that doesn't, e.g. a fresh test vault, OR set the date forward and re-run after deleting today's test entries).

If you can't engineer this state easily, skip this smoke and rely on the unit testability of the error path (the script regex `/not found/i` classifier is already tested in Phase A).

Expected: stderr `{"error":"Entry not found: no prior entry today to roll from. Pass --start explicitly via 'entry add'.","code":"NOT_FOUND"}`, exit 4.

- [x] **Step 5: Commit**

```sh
git add cli/src/commands/entry.ts
git commit -m "feat(cli): add entry now convenience subcommand"
```

---

## Task 7: Phase B acceptance + rebuild binary

- [x] **Step 1: Run the full test suite**

```sh
cd cli && bun test
```

Expected: 30 pass / 0 fail.

- [x] **Step 2: Run the full typecheck**

```sh
cd cli && bun run typecheck
```

Expected: exit 0.

- [x] **Step 3: Rebuild the binary**

```sh
cd cli && bun run build
```

Expected: `cli/dist/wdttg-obsidian-darwin-arm64` exists, ad-hoc signed.

```sh
cd cli && ./dist/wdttg-obsidian-darwin-arm64 --version
```

Expected: `0.2.0` (bumped in Task 1).

- [x] **Step 4: Run the Phase B acceptance matrix end-to-end against the compiled binary**

For each row, run from the repo root. Use `personal-vault` for unambiguous targeting. If you don't have entries to update/delete in that vault, run Tasks 3 → 4 → 5 in order so each smoke uses the entry the previous smoke left behind.

| # | Command | Expectation |
|---|---|---|
| 1 | `cli/dist/wdttg-obsidian-darwin-arm64 --version` | `0.2.0`, exit 0 |
| 2 | `cli/dist/wdttg-obsidian-darwin-arm64 --vault personal-vault vault status` | success JSON, exit 0 (global flag works on the left side) |
| 3 | `cli/dist/wdttg-obsidian-darwin-arm64 vault status --vault personal-vault` | success JSON, exit 0 (global flag still works on the right side) |
| 4 | `cli/dist/wdttg-obsidian-darwin-arm64 --vault personal-vault entry add --start "2024-06-15 14:00" --end "2024-06-15 14:30" --client personal --description "phase-b acceptance"` | new-entry JSON, exit 0 |
| 5 | `cli/dist/wdttg-obsidian-darwin-arm64 --vault personal-vault entry add --start "2024-06-15 14:15" --end "2024-06-15 14:45" --client personal; echo exit=$?` | OVERLAP envelope, exit 3 |
| 6 | `cli/dist/wdttg-obsidian-darwin-arm64 --vault personal-vault entry update --start "2024-06-15 14:00" --end "2024-06-15 14:30" --description "phase-b acceptance updated"` | updated entry JSON, exit 0 |
| 7 | `cli/dist/wdttg-obsidian-darwin-arm64 --vault personal-vault entry update --start "1999-01-01 00:00" --end "1999-01-01 01:00" --description "x"; echo exit=$?` | NOT_FOUND envelope, exit 4 |
| 8 | `cli/dist/wdttg-obsidian-darwin-arm64 --vault personal-vault entry update --start "2024-06-15 14:00" --end "2024-06-15 14:30"; echo exit=$?` | USAGE envelope ("pass at least one of..."), exit 2 |
| 9 | `cli/dist/wdttg-obsidian-darwin-arm64 --vault personal-vault entry delete --start "2024-06-15 14:00" --end "2024-06-15 14:30"` | `{"deleted":...}`, exit 0 |
| 10 | `cli/dist/wdttg-obsidian-darwin-arm64 --vault personal-vault entry get --start "2024-06-15 14:00" --end "2024-06-15 14:30"; echo exit=$?` | NOT_FOUND envelope, exit 4 (verifies the delete actually wrote through) |
| 11 | `cli/dist/wdttg-obsidian-darwin-arm64 --vault personal-vault entry add --start "yesterday" --end "2024-06-15 14:30" --client personal; echo exit=$?` | USAGE envelope from `assertDateTime`, exit 2 |
| 12 | `cli/dist/wdttg-obsidian-darwin-arm64 entry add --start "2024-06-15 14:00" --end "2024-06-15 14:30" --client personal; echo exit=$?` | USAGE envelope (no vault resolved), exit 2 |

If any row fails, **do not declare Phase B done**. Capture the actual output, identify the bug, fix it, re-run the failing rows.

- [x] **Step 5: Final wrap-up**

No "phase B done" commit needed — the prior commits cover all the work. If a follow-up fix was needed during acceptance, commit it now and re-run the failing rows.

---

## What's not in Phase B (so the executor doesn't go off-script)

- `client/project/activity` CRUD subcommands — Phase C.
- Plugin-side `dataManager.addClient/updateClient/deleteClient` methods — Phase C (per design spec §14 #12).
- Reports (`report day/week/month/range`) — Phase C.
- `--output table|yaml|csv` formatters — Phase C.
- `--dry-run` wiring at the command layer (the `evalInObsidian` flag exists but no command exposes it) — defer; revisit only if a use case appears.
- Cross-platform build targets — Phase D.
- In-plugin installer UI + `cli` settings keys — Phase D.
- CI release pipeline changes — Phase D.
- Integration tests under `cli/tests/integration/` — Phase E.
- README expansion (runtime prerequisites, env var docs) — Phase E.
