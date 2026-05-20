# wdttg-obsidian CLI — Phase A Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a working `wdttg-obsidian` CLI binary (darwin-arm64) with `vault list`, `vault status`, `entry list`, and `entry get` subcommands. End-to-end `obsidian eval` round-trip against the in-repo dev vault is the acceptance test.

**Architecture:** Bun TypeScript CLI under `cli/`, sibling to the plugin's `src/`. Spawns `obsidian vault=<name> eval code='<js>'` per call; reads stdout, strips the `=> ` prefix, parses a JSON envelope. Subcommand parsing via `commander`. JSON output by default. No persistent state.

**Tech Stack:** Bun 1.3+, TypeScript, `commander`, `bun:test`.

**Reference design:** [`docs/superpowers/specs/2026-05-19-wdttg-obsidian-cli-design.md`](../specs/2026-05-19-wdttg-obsidian-cli-design.md). Phase A == commits A1+A2+A3 in §13 of that spec.

**Scope boundaries for Phase A:**
- Single build target: `darwin-arm64` only. Other platforms come in Phase D.
- Output format: JSON only. `--output table|yaml|csv` is a Phase C task.
- Vault resolution: `--vault <name>` flag or `WDTTG_VAULT` env var. Auto-detect (probe each vault for the plugin) is Phase B.
- No `findOverlaps` exposure yet — that surfaces in Phase B alongside writes.

---

## Files this plan creates

| Path | Responsibility |
|---|---|
| `cli/package.json` | Bun project manifest, depends on `commander`. |
| `cli/tsconfig.json` | TypeScript config (`moduleResolution: "bundler"`, Bun types). |
| `cli/.gitignore` | Ignores `node_modules/` and `dist/`. |
| `cli/README.md` | Placeholder; full docs in Phase E. |
| `cli/src/main.ts` | Entry point. Wires commander, dispatches to subcommands. |
| `cli/src/errors.ts` | `CliError` class + `EXIT_CODES` map. |
| `cli/src/output.ts` | `writeJson(data)`, `writeError(err)` — JSON only for Phase A. |
| `cli/src/eval.ts` | `evalInObsidian(script, vault)` + pure helpers (`buildEvalCode`, `parseEvalOutput`). |
| `cli/src/types.ts` | TS mirrors of plugin types (`TimeEntry`, `Client`, `Project`, `Activity`). Hand-copied; no imports across the boundary. |
| `cli/src/commands/vault.ts` | `vault list`, `vault status` subcommands. |
| `cli/src/commands/entry.ts` | `entry list`, `entry get` subcommands. |
| `cli/build.ts` | Single-target build script for darwin-arm64. |
| `cli/tests/errors.test.ts` | Unit tests for `CliError` + exit codes. |
| `cli/tests/output.test.ts` | Unit tests for `writeJson`/`writeError`. |
| `cli/tests/eval.test.ts` | Unit tests for `buildEvalCode` + `parseEvalOutput`. |

No plugin-side changes in Phase A.

---

## Task 1: Scaffold the Bun project

**Files:**
- Create: `cli/package.json`
- Create: `cli/tsconfig.json`
- Create: `cli/.gitignore`
- Create: `cli/README.md`
- Create: `cli/src/main.ts`

- [ ] **Step 1: Write `cli/package.json`**

```json
{
  "name": "wdttg-obsidian-cli",
  "version": "0.1.0",
  "private": true,
  "description": "CLI companion to the Where Did The Time Go Obsidian plugin",
  "type": "module",
  "scripts": {
    "build": "bun run build.ts",
    "test": "bun test",
    "typecheck": "tsc --noEmit",
    "start": "bun run src/main.ts"
  },
  "dependencies": {
    "commander": "^14.0.0"
  },
  "devDependencies": {
    "@types/bun": "latest",
    "typescript": "^5.9.0"
  }
}
```

- [ ] **Step 2: Write `cli/tsconfig.json`**

```json
{
  "compilerOptions": {
    "lib": ["ESNext"],
    "target": "ESNext",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "moduleDetection": "force",
    "allowImportingTsExtensions": true,
    "noEmit": true,
    "strict": true,
    "skipLibCheck": true,
    "types": ["bun"],
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "verbatimModuleSyntax": true
  },
  "include": ["src/**/*", "tests/**/*", "build.ts"]
}
```

- [ ] **Step 3: Write `cli/.gitignore`**

```
node_modules/
dist/
*.log
.DS_Store
```

- [ ] **Step 4: Write `cli/README.md`**

```markdown
# wdttg-obsidian CLI

CLI companion to the *Where Did The Time Go* Obsidian plugin.

Status: Phase A (read-only). See `docs/superpowers/specs/2026-05-19-wdttg-obsidian-cli-design.md` for the full design.

## Quick start (dev)

```sh
cd cli
bun install
bun run build           # writes dist/wdttg-obsidian-darwin-arm64
./dist/wdttg-obsidian-darwin-arm64 vault status --vault where-did-the-time-go-vault
```
```

- [ ] **Step 5: Write minimal `cli/src/main.ts`**

```ts
#!/usr/bin/env bun
import { Command } from "commander";

const program = new Command();
program
  .name("wdttg-obsidian")
  .description("CLI companion to the Where Did The Time Go Obsidian plugin")
  .version("0.1.0", "-V, --version");

program.parseAsync(process.argv).catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
```

- [ ] **Step 6: Install dependencies**

Run from repo root:
```sh
cd cli && bun install
```

Expected: `bun install` completes, `cli/node_modules/` and `cli/bun.lock` (or `bun.lockb`) created.

- [ ] **Step 7: Verify `--version` works in dev mode**

```sh
cd cli && bun run src/main.ts --version
```

Expected output:
```
0.1.0
```

- [ ] **Step 8: Commit**

```sh
git add cli/package.json cli/tsconfig.json cli/.gitignore cli/README.md cli/src/main.ts cli/bun.lock
git commit -m "feat(cli): scaffold Bun project under cli/"
```

---

## Task 2: Errors module + exit code map (TDD)

**Files:**
- Create: `cli/src/errors.ts`
- Create: `cli/tests/errors.test.ts`

- [ ] **Step 1: Write the failing tests in `cli/tests/errors.test.ts`**

```ts
import { describe, expect, it } from "bun:test";
import { CliError, exitCodeFor, type ErrorCode } from "../src/errors.ts";

describe("CliError", () => {
  it("captures message and code", () => {
    const err = new CliError("boom", "OVERLAP");
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe("boom");
    expect(err.code).toBe("OVERLAP");
    expect(err.name).toBe("CliError");
  });

  it("supports optional details", () => {
    const err = new CliError("nope", "NOT_FOUND", { id: "acme" });
    expect(err.details).toEqual({ id: "acme" });
  });
});

describe("exitCodeFor", () => {
  it("maps known codes", () => {
    const cases: Array<[ErrorCode, number]> = [
      ["RUNTIME", 1],
      ["USAGE", 2],
      ["OVERLAP", 3],
      ["CONFLICT", 3],
      ["NOT_FOUND", 4],
    ];
    for (const [code, expected] of cases) {
      expect(exitCodeFor(code)).toBe(expected);
    }
  });

  it("falls back to 1 for unknown codes", () => {
    expect(exitCodeFor("__never__" as ErrorCode)).toBe(1);
  });
});
```

- [ ] **Step 2: Run tests, verify they fail**

```sh
cd cli && bun test tests/errors.test.ts
```

Expected: fails with "Cannot resolve `../src/errors.ts`".

- [ ] **Step 3: Implement `cli/src/errors.ts`**

```ts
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
```

- [ ] **Step 4: Run tests, verify they pass**

```sh
cd cli && bun test tests/errors.test.ts
```

Expected: `4 pass, 0 fail` across both `describe` blocks.

- [ ] **Step 5: Commit**

```sh
git add cli/src/errors.ts cli/tests/errors.test.ts
git commit -m "feat(cli): add CliError + exit code map"
```

---

## Task 3: JSON output module (TDD)

**Files:**
- Create: `cli/src/output.ts`
- Create: `cli/tests/output.test.ts`

- [ ] **Step 1: Write the failing tests in `cli/tests/output.test.ts`**

```ts
import { describe, expect, it } from "bun:test";
import { CliError } from "../src/errors.ts";
import { renderJson, renderError } from "../src/output.ts";

describe("renderJson", () => {
  it("serializes plain objects with 2-space indent", () => {
    expect(renderJson({ a: 1 })).toBe('{\n  "a": 1\n}');
  });

  it("serializes arrays", () => {
    expect(renderJson([1, 2, 3])).toBe("[\n  1,\n  2,\n  3\n]");
  });
});

describe("renderError", () => {
  it("produces a single-line JSON envelope from a CliError", () => {
    const err = new CliError("bad thing", "OVERLAP", { with: "old" });
    const out = renderError(err);
    expect(out).not.toContain("\n");
    expect(JSON.parse(out)).toEqual({
      error: "bad thing",
      code: "OVERLAP",
      details: { with: "old" },
    });
  });

  it("classifies plain Error as RUNTIME with no details", () => {
    const out = renderError(new Error("kaboom"));
    expect(JSON.parse(out)).toEqual({ error: "kaboom", code: "RUNTIME" });
  });
});
```

- [ ] **Step 2: Run tests, verify they fail**

```sh
cd cli && bun test tests/output.test.ts
```

Expected: fails with "Cannot resolve `../src/output.ts`".

- [ ] **Step 3: Implement `cli/src/output.ts`**

```ts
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
```

- [ ] **Step 4: Run tests, verify they pass**

```sh
cd cli && bun test tests/output.test.ts
```

Expected: `4 pass, 0 fail`.

- [ ] **Step 5: Commit**

```sh
git add cli/src/output.ts cli/tests/output.test.ts
git commit -m "feat(cli): add JSON output helpers"
```

---

## Task 4: Eval helper — pure pieces (TDD)

**Files:**
- Create: `cli/src/eval.ts`
- Create: `cli/tests/eval.test.ts`

This task implements the two pure pieces of the eval helper: the JS payload composer (`buildEvalCode`) and the stdout parser (`parseEvalOutput`). The `spawn`-based wrapper is added in Task 5 (not unit-tested in Phase A; integration tested in Phase E).

- [ ] **Step 1: Write the failing tests in `cli/tests/eval.test.ts`**

```ts
import { describe, expect, it } from "bun:test";
import { CliError } from "../src/errors.ts";
import { buildEvalCode, parseEvalOutput } from "../src/eval.ts";

describe("buildEvalCode", () => {
  it("wraps the script body in an async IIFE that returns a JSON envelope", () => {
    const code = buildEvalCode("return 42");
    expect(code).toContain('app.plugins.plugins["where-did-the-time-go"]');
    expect(code).toContain("return 42");
    expect(code).toContain('ok: true');
    expect(code).toContain('ok: false');
  });

  it("classifies overlap, conflict, not-found, and invalid-datetime errors", () => {
    const code = buildEvalCode("");
    expect(code).toContain('overlaps with an existing');
    expect(code).toContain('already exists');
    expect(code).toContain('not found');
    expect(code).toContain('invalid datetime');
  });
});

describe("parseEvalOutput", () => {
  it("returns data on ok=true", () => {
    const stdout = 'noise about installer\n=> {"ok":true,"data":{"x":1}}\n';
    expect(parseEvalOutput(stdout)).toEqual({ x: 1 });
  });

  it("throws CliError with the classified code on ok=false", () => {
    const stdout = '=> {"ok":false,"error":"Entry overlaps...","code":"OVERLAP"}';
    expect(() => parseEvalOutput(stdout)).toThrow(CliError);
    try {
      parseEvalOutput(stdout);
    } catch (e) {
      expect(e).toBeInstanceOf(CliError);
      expect((e as CliError).code).toBe("OVERLAP");
      expect((e as CliError).message).toBe("Entry overlaps...");
    }
  });

  it("throws RUNTIME when no => line is found", () => {
    expect(() => parseEvalOutput("some junk\nno arrow here")).toThrow(
      /unexpected obsidian eval output/i,
    );
  });

  it("throws RUNTIME when the result is not valid JSON", () => {
    expect(() => parseEvalOutput("=> not json")).toThrow(/parse/i);
  });
});
```

- [ ] **Step 2: Run tests, verify they fail**

```sh
cd cli && bun test tests/eval.test.ts
```

Expected: fails with module resolution error.

- [ ] **Step 3: Implement the pure pieces of `cli/src/eval.ts`**

```ts
import { CliError, type ErrorCode } from "./errors.ts";

export function buildEvalCode(scriptBody: string): string {
  return `
    (async () => {
      try {
        const plugin = app.plugins.plugins["where-did-the-time-go"];
        if (!plugin) throw new Error("Plugin not loaded");
        const dm = plugin.dataManager;
        const settings = plugin.settings;
        const result = await (async () => { ${scriptBody} })();
        return JSON.stringify({ ok: true, data: result });
      } catch (e) {
        const msg = (e && e.message) || String(e);
        let code = "RUNTIME";
        if (/overlaps with an existing/i.test(msg)) code = "OVERLAP";
        else if (/already exists/i.test(msg)) code = "CONFLICT";
        else if (/not found/i.test(msg)) code = "NOT_FOUND";
        else if (/invalid datetime/i.test(msg)) code = "USAGE";
        return JSON.stringify({ ok: false, error: msg, code });
      }
    })()
  `;
}

type EvalEnvelope =
  | { ok: true; data: unknown }
  | { ok: false; error: string; code: ErrorCode };

export function parseEvalOutput(stdout: string): unknown {
  const lines = stdout.split("\n").map((l) => l.trimEnd()).filter(Boolean);
  const arrowLine = [...lines].reverse().find((l) => l.startsWith("=> "));
  if (!arrowLine) {
    throw new CliError(
      `unexpected obsidian eval output: ${stdout.slice(0, 200)}`,
      "RUNTIME",
    );
  }
  const json = arrowLine.slice(3);
  let env: EvalEnvelope;
  try {
    env = JSON.parse(json) as EvalEnvelope;
  } catch (err) {
    throw new CliError(
      `failed to parse eval result JSON: ${(err as Error).message}; raw=${json.slice(0, 200)}`,
      "RUNTIME",
    );
  }
  if (!env.ok) {
    throw new CliError(env.error, env.code);
  }
  return env.data;
}
```

- [ ] **Step 4: Run tests, verify they pass**

```sh
cd cli && bun test tests/eval.test.ts
```

Expected: `6 pass, 0 fail`.

- [ ] **Step 5: Commit**

```sh
git add cli/src/eval.ts cli/tests/eval.test.ts
git commit -m "feat(cli): add eval payload composer + stdout parser"
```

---

## Task 5: Eval helper — spawn wrapper + types

**Files:**
- Modify: `cli/src/eval.ts` (add `evalInObsidian`)
- Create: `cli/src/types.ts`

No new tests in this task — the spawn round-trip is exercised end-to-end by the integration tests in Task 8 and Phase E. Unit-mocking `Bun.spawn` is not worth the ceremony.

- [ ] **Step 1: Create `cli/src/types.ts` mirroring the plugin's shapes**

```ts
// Manually mirrored from src/types.ts in the plugin. Update when the plugin
// shape changes; there is no compile-time link between the two.
//
// IMPORTANT: in memory the plugin stores `start` and `end` as "HH:mm" only
// (formatted off `startDateTime`). On INPUT to `createEntry`/`updateEntry`
// the plugin expects full "YYYY-MM-DD HH:mm" strings — same field name,
// different content. Phase A is read-only so we only see the HH:mm form;
// Phase B handles the write-side asymmetry.

export interface TimeEntry {
  date: string;            // YYYY-MM-DD
  start: string;           // "HH:mm" on read; "YYYY-MM-DD HH:mm" on write
  end: string;             // same as start
  description: string;
  project?: string;
  activity?: string;
  client: string;
  linkedNote?: string;
  startDateTime?: string;  // ISO string after JSON.stringify of the Date
  endDateTime?: string;
  lineNumber?: number;
  durationMinutes?: number;
}

export interface Client {
  id: string;
  name: string;
  color: string;
  archived: boolean;
  rate: number;
  currency: string;
  address?: string;
  email?: string;
  taxId?: string;
  paymentTerms?: string;
  notes?: string;
}

export interface Project {
  id: string;
  name: string;
  color: string;
  archived: boolean;
  clientId: string;
  rateOverride?: number;
}

export interface Activity {
  id: string;
  name: string;
  color: string;
  clientId: string;
}
```

- [ ] **Step 2: Append `evalInObsidian` + `resolveVault` to `cli/src/eval.ts`**

Add at the bottom of the existing file:

```ts
export function resolveVault(flagValue: string | undefined): string {
  const v = flagValue ?? process.env.WDTTG_VAULT;
  if (!v || v.trim() === "") {
    throw new CliError(
      "no vault specified — pass --vault <name> or set WDTTG_VAULT",
      "USAGE",
    );
  }
  return v;
}

export interface EvalOptions {
  vault: string;
  verbose?: boolean;
  dryRun?: boolean;
}

export async function evalInObsidian<T>(
  scriptBody: string,
  opts: EvalOptions,
): Promise<T> {
  const code = buildEvalCode(scriptBody);

  if (opts.dryRun) {
    console.error("[dry-run] obsidian", `vault=${opts.vault}`, "eval", `code=<${code.length} chars>`);
    console.error("[dry-run] script body:");
    console.error(scriptBody);
    return undefined as T;
  }

  if (opts.verbose) {
    console.error(`[verbose] obsidian vault=${opts.vault} eval code=<${code.length} chars>`);
  }

  const t0 = performance.now();
  const proc = Bun.spawn(
    ["obsidian", `vault=${opts.vault}`, "eval", `code=${code}`],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);

  if (opts.verbose) {
    console.error(`[verbose] obsidian eval took ${Math.round(performance.now() - t0)}ms`);
  }

  if (exitCode !== 0) {
    throw new CliError(
      `obsidian CLI exited with code ${exitCode}: ${stderr.trim() || "(no stderr)"}`,
      "RUNTIME",
    );
  }

  return parseEvalOutput(stdout) as T;
}
```

- [ ] **Step 3: Type-check the project**

```sh
cd cli && bun run typecheck
```

Expected: no errors.

- [ ] **Step 4: Re-run all tests**

```sh
cd cli && bun test
```

Expected: all tests still pass (4 errors + 4 output + 6 eval = 14 total).

- [ ] **Step 5: Commit**

```sh
git add cli/src/eval.ts cli/src/types.ts
git commit -m "feat(cli): add evalInObsidian spawn wrapper + shared types"
```

---

## Task 6: Vault subcommand (`vault list`, `vault status`)

**Files:**
- Create: `cli/src/commands/vault.ts`
- Modify: `cli/src/main.ts` (register the subcommand)

This task adds the first user-facing surface. `vault list` shells out to `obsidian vaults verbose` — no eval needed. `vault status` does a tiny eval probe to confirm the plugin is loaded and to return its version.

- [ ] **Step 1: Create `cli/src/commands/vault.ts`**

```ts
import { Command } from "commander";
import { CliError } from "../errors.ts";
import { evalInObsidian, resolveVault } from "../eval.ts";
import { renderJson } from "../output.ts";

interface VaultEntry {
  name: string;
  path: string;
}

async function listKnownVaults(): Promise<VaultEntry[]> {
  let proc;
  try {
    proc = Bun.spawn(["obsidian", "vaults", "verbose"], {
      stdout: "pipe",
      stderr: "pipe",
    });
  } catch (err) {
    throw new CliError(
      `failed to spawn obsidian CLI (is it installed and on PATH?): ${(err as Error).message}`,
      "RUNTIME",
    );
  }
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (exitCode !== 0) {
    throw new CliError(
      `obsidian vaults verbose exited ${exitCode}: ${stderr.trim()}`,
      "RUNTIME",
    );
  }
  // Each non-empty stdout line is "<name>\t<path>". Obsidian also prints
  // installer/log noise on stderr (already discarded) and may print log
  // lines on stdout *before* the data; those won't contain a tab and
  // should be ignored.
  return stdout
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.includes("\t"))
    .map((l) => {
      const [name, ...rest] = l.split("\t");
      return { name, path: rest.join("\t") };
    });
}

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
      const vaultName = resolveVault(opts.vault);
      const all = await listKnownVaults();
      const matches = all.filter((v) => v.name === vaultName);
      if (matches.length === 0) {
        throw new CliError(
          `vault "${vaultName}" not known to Obsidian. Available: ${all.map((v) => v.name).join(", ")}`,
          "NOT_FOUND",
          { available: all },
        );
      }
      if (matches.length > 1) {
        throw new CliError(
          `vault name "${vaultName}" is ambiguous (${matches.length} vaults share it). Rename one to disambiguate.`,
          "CONFLICT",
          { matches },
        );
      }

      const data = await evalInObsidian<{
        pluginVersion: string;
        vaultName: string;
        vaultPath: string;
      }>(
        `
        // The wrapper in buildEvalCode already guarantees the plugin is
        // loaded (it throws "Plugin not loaded" if not), so accessing
        // p.manifest.version directly is safe here.
        const p = app.plugins.plugins["where-did-the-time-go"];
        return {
          pluginVersion: p.manifest.version,
          vaultName: app.vault.getName(),
          vaultPath: app.vault.adapter.basePath ?? ""
        };
      `,
        { vault: vaultName, verbose: opts.verbose },
      );

      const result = {
        obsidian: { running: true },
        vault: { name: data.vaultName, path: data.vaultPath },
        plugin: {
          id: "where-did-the-time-go",
          version: data.pluginVersion,
        },
      };
      process.stdout.write(renderJson(result) + "\n");
    });
}
```

- [ ] **Step 2: Register the subcommand in `cli/src/main.ts`**

Replace the entire file with:

```ts
#!/usr/bin/env bun
import { Command } from "commander";
import { CliError, exitCodeFor, type ErrorCode } from "./errors.ts";
import { renderError } from "./output.ts";
import { registerVaultCommand } from "./commands/vault.ts";

const program = new Command();
program
  .name("wdttg-obsidian")
  .description("CLI companion to the Where Did The Time Go Obsidian plugin")
  .version("0.1.0", "-V, --version");

registerVaultCommand(program);

program.parseAsync(process.argv).catch((err: unknown) => {
  const stderrLine = renderError(err);
  process.stderr.write(stderrLine + "\n");
  const code: ErrorCode =
    err instanceof CliError ? err.code : "RUNTIME";
  process.exit(exitCodeFor(code));
});
```

- [ ] **Step 3: Type-check**

```sh
cd cli && bun run typecheck
```

Expected: no errors.

- [ ] **Step 4: Smoke `vault list` against the live environment**

```sh
cd cli && bun run src/main.ts vault list
```

Expected: JSON array of `{name, path}` objects. Must include at least one entry where `name === "where-did-the-time-go-vault"`.

- [ ] **Step 5: Smoke `vault status` against the in-repo dev vault**

Prereq: Obsidian must be running and the `where-did-the-time-go-vault` (the in-repo one under `vaults/`) must be open.

```sh
cd cli && bun run src/main.ts vault status --vault where-did-the-time-go-vault
```

Expected: JSON like
```json
{
  "obsidian": { "running": true },
  "vault": { "name": "where-did-the-time-go-vault", "path": "/Users/plattnum/repos/where-did-the-time-go/vaults/where-did-the-time-go-vault" },
  "plugin": { "id": "where-did-the-time-go", "version": "1.0.6" }
}
```

If the user has two vaults named `where-did-the-time-go-vault` (one in the repo, one under `~/repos/obsidian-vaults/`), expect a `CONFLICT` error with code 3 and details listing the matches. That is the documented behavior in §8 of the design spec — note the ambiguity in the commit body but **do not change the design**; renaming is the user's call.

- [ ] **Step 6: Commit**

```sh
git add cli/src/commands/vault.ts cli/src/main.ts
git commit -m "feat(cli): add vault list and vault status subcommands"
```

---

## Task 7: Entry subcommand (`entry list`, `entry get`)

**Files:**
- Create: `cli/src/commands/entry.ts`
- Modify: `cli/src/main.ts` (register the subcommand)

`entry list` supports four mutually-exclusive selectors: `--month`, `--from/--to`, `--today`. If multiple are passed, error with USAGE. If none are passed, default to `--today`.

In-eval filtering by `--client`/`--project`/`--activity` is done inside the payload so the round-trip stays at one eval.

- [ ] **Step 1: Create `cli/src/commands/entry.ts`**

```ts
import { Command } from "commander";
import { CliError } from "../errors.ts";
import { evalInObsidian, resolveVault } from "../eval.ts";
import { renderJson } from "../output.ts";
import type { TimeEntry } from "../types.ts";

interface ListOpts {
  vault?: string;
  month?: string;
  from?: string;
  to?: string;
  today?: boolean;
  client?: string;
  project?: string;
  activity?: string;
  verbose?: boolean;
}

interface GetOpts {
  vault?: string;
  start: string;
  end: string;
  verbose?: boolean;
}

const MONTH_RE = /^\d{4}-\d{2}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

function validateListOpts(opts: ListOpts): void {
  const selectors = [opts.month, opts.from || opts.to, opts.today].filter(Boolean);
  if (selectors.length > 1) {
    throw new CliError(
      "pass only one of --month, --from/--to, --today",
      "USAGE",
    );
  }
  if (opts.month && !MONTH_RE.test(opts.month)) {
    throw new CliError(`--month must be YYYY-MM (got "${opts.month}")`, "USAGE");
  }
  if (opts.from && !DATE_RE.test(opts.from)) {
    throw new CliError(`--from must be YYYY-MM-DD (got "${opts.from}")`, "USAGE");
  }
  if (opts.to && !DATE_RE.test(opts.to)) {
    throw new CliError(`--to must be YYYY-MM-DD (got "${opts.to}")`, "USAGE");
  }
  if ((opts.from && !opts.to) || (opts.to && !opts.from)) {
    throw new CliError("pass both --from and --to together", "USAGE");
  }
}

function buildListScript(opts: ListOpts): string {
  // Filters that always apply inside the payload. An empty filter value
  // means "no filter" — the in-eval check short-circuits.
  const client = JSON.stringify(opts.client ?? "");
  const project = JSON.stringify(opts.project ?? "");
  const activity = JSON.stringify(opts.activity ?? "");
  const filters = `
    .filter(e => { const v = ${client};   return v === "" || e.client   === v; })
    .filter(e => { const v = ${project};  return v === "" || e.project  === v; })
    .filter(e => { const v = ${activity}; return v === "" || e.activity === v; })
  `;

  if (opts.month) {
    return `
      const parsed = await dm.loadMonth(${JSON.stringify(opts.month)});
      return parsed.entries${filters};
    `;
  }
  if (opts.from && opts.to) {
    return `
      const start = new Date(${JSON.stringify(opts.from)} + "T00:00:00");
      const end   = new Date(${JSON.stringify(opts.to)} + "T23:59:59");
      const entries = await dm.loadDateRange(start, end);
      return entries${filters};
    `;
  }
  // default: today
  return `
    const entries = await dm.loadTodayEntries();
    return entries${filters};
  `;
}

export function registerEntryCommand(program: Command): void {
  const entry = program.command("entry").description("Time entry operations");

  entry
    .command("list")
    .description("List time entries")
    .option("--vault <name>", "vault name (overrides WDTTG_VAULT)")
    .option("--month <YYYY-MM>", "list a whole month")
    .option("--from <YYYY-MM-DD>", "range start (requires --to)")
    .option("--to <YYYY-MM-DD>", "range end (requires --from)")
    .option("--today", "today only (default if no other selector)")
    .option("--client <id>", "filter by client id")
    .option("--project <id>", "filter by project id")
    .option("--activity <id>", "filter by activity id")
    .option("--verbose", "log eval timings to stderr")
    .action(async (opts: ListOpts) => {
      validateListOpts(opts);
      const vault = resolveVault(opts.vault);
      const script = buildListScript(opts);
      const entries = await evalInObsidian<TimeEntry[]>(script, {
        vault,
        verbose: opts.verbose,
      });
      process.stdout.write(renderJson(entries) + "\n");
    });

  entry
    .command("get")
    .description("Get a single entry by (start, end) identity")
    .requiredOption("--start <YYYY-MM-DD HH:mm>", "entry start datetime")
    .requiredOption("--end <YYYY-MM-DD HH:mm>", "entry end datetime")
    .option("--vault <name>", "vault name (overrides WDTTG_VAULT)")
    .option("--verbose", "log eval timings to stderr")
    .action(async (opts: GetOpts) => {
      if (!DATETIME_RE.test(opts.start)) {
        throw new CliError(`--start must be "YYYY-MM-DD HH:mm" (got "${opts.start}")`, "USAGE");
      }
      if (!DATETIME_RE.test(opts.end)) {
        throw new CliError(`--end must be "YYYY-MM-DD HH:mm" (got "${opts.end}")`, "USAGE");
      }
      const vault = resolveVault(opts.vault);
      // Identity is the (startDateTime, endDateTime) timestamp pair because
      // the plugin returns `start`/`end` as HH:mm only; comparing strings
      // would not survive cross-midnight (+1) entries. We turn the user's
      // full "YYYY-MM-DD HH:mm" strings into Dates inside the eval and
      // compare by getTime().
      const script = `
        const startStr = ${JSON.stringify(opts.start)};
        const endStr   = ${JSON.stringify(opts.end)};
        const targetStart = new Date(startStr.replace(" ", "T"));
        const targetEnd   = new Date(endStr.replace(" ", "T"));
        const date  = startStr.substring(0, 10);
        const onDate = await dm.loadEntriesForDate(new Date(date + "T00:00:00"));
        const found = onDate.find(e =>
          e.startDateTime && e.endDateTime &&
          new Date(e.startDateTime).getTime() === targetStart.getTime() &&
          new Date(e.endDateTime).getTime()   === targetEnd.getTime()
        );
        if (!found) throw new Error("Entry not found: " + startStr + " to " + endStr);
        return found;
      `;
      const entry = await evalInObsidian<TimeEntry>(script, {
        vault,
        verbose: opts.verbose,
      });
      process.stdout.write(renderJson(entry) + "\n");
    });
}
```

- [ ] **Step 2: Register the subcommand in `cli/src/main.ts`**

Update `cli/src/main.ts` to add the import and `registerEntryCommand` call:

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
  .version("0.1.0", "-V, --version")
  .exitOverride()
  .configureOutput({ writeErr: () => {} });

registerVaultCommand(program);
registerEntryCommand(program);

program.parseAsync(process.argv).catch((err: unknown) => {
  if (err instanceof CommanderError) {
    // Help/version are intentional non-errors; commander already wrote help
    // text to stdout via writeOut (which we did not suppress).
    if (
      err.code === "commander.helpDisplayed" ||
      err.code === "commander.help" ||
      err.code === "commander.version"
    ) {
      process.exit(0);
    }
    // Everything else (missing required option, unknown option, invalid
    // arg) is a USAGE error per spec §6.2.
    const cliErr = new CliError(err.message, "USAGE");
    process.stderr.write(renderError(cliErr) + "\n");
    process.exit(exitCodeFor("USAGE"));
  }

  process.stderr.write(renderError(err) + "\n");
  const code: ErrorCode = err instanceof CliError ? err.code : "RUNTIME";
  process.exit(exitCodeFor(code));
});
```

- [ ] **Step 3: Type-check**

```sh
cd cli && bun run typecheck
```

Expected: no errors.

- [ ] **Step 4: Smoke `entry list --month` against the dev vault**

```sh
cd cli && bun run src/main.ts entry list --vault where-did-the-time-go-vault --month 2026-01
```

Expected: JSON array. The in-repo vault has `vaults/where-did-the-time-go-vault/TimeTracking/2026-01.md` so this should return a non-empty list of entries.

- [ ] **Step 5: Smoke `entry list --today`**

```sh
cd cli && bun run src/main.ts entry list --vault where-did-the-time-go-vault --today
```

Expected: JSON array (possibly `[]` if no entries today, that's fine).

- [ ] **Step 6: Smoke `entry get` against a known entry**

First find a real entry via `entry list --month 2026-01`. Then plug its `start`/`end` (full `YYYY-MM-DD HH:mm`) into:

```sh
cd cli && bun run src/main.ts entry get --vault where-did-the-time-go-vault \
  --start "YYYY-MM-DD HH:mm" --end "YYYY-MM-DD HH:mm"
```

Expected: that single entry as JSON.

- [ ] **Step 7: Verify error mapping**

```sh
cd cli && bun run src/main.ts entry get --vault where-did-the-time-go-vault \
  --start "1999-01-01 00:00" --end "1999-01-01 01:00"
echo "exit=$?"
```

Expected: stderr contains `{"error":"Entry not found...","code":"NOT_FOUND"}`, exit code is `4`.

- [ ] **Step 8: Commit**

```sh
git add cli/src/commands/entry.ts cli/src/main.ts
git commit -m "feat(cli): add entry list and entry get subcommands"
```

---

## Task 8: Build script + dist binary

**Files:**
- Create: `cli/build.ts`

- [ ] **Step 1: Write `cli/build.ts`**

```ts
import { mkdir } from "node:fs/promises";

await mkdir("dist", { recursive: true });

// Phase A: single target. Phase D adds the other three.
const target = "bun-darwin-arm64";
const outfile = "dist/wdttg-obsidian-darwin-arm64";

console.error(`Building ${target} -> ${outfile}`);

// `bun build --compile` is only available via the CLI (not Bun.build()),
// so we shell out. If a future Bun version adds --compile to the JS API,
// swap this for a Bun.build({ compile: true }) call.
const proc = Bun.spawn(
  ["bun", "build", "src/main.ts", "--compile", `--target=${target}`, "--outfile", outfile],
  { stdout: "inherit", stderr: "inherit" },
);
const exit = await proc.exited;
if (exit !== 0) process.exit(exit);

console.error(`Built ${outfile}`);
```

- [ ] **Step 2: Run the build**

```sh
cd cli && bun run build
```

Expected: stderr shows `Bundled <bytes> bytes for darwin-arm64` (or similar) and `dist/wdttg-obsidian-darwin-arm64` exists. Size will be ~50–80MB (includes the Bun runtime).

- [ ] **Step 3: Verify the compiled binary**

```sh
cd cli && ./dist/wdttg-obsidian-darwin-arm64 --version
```

Expected: `0.1.0`

```sh
cd cli && ./dist/wdttg-obsidian-darwin-arm64 vault list
```

Expected: same JSON output as `bun run src/main.ts vault list`.

```sh
cd cli && ./dist/wdttg-obsidian-darwin-arm64 vault status --vault where-did-the-time-go-vault
```

Expected: same JSON output as the dev-mode equivalent.

- [ ] **Step 4: Commit**

```sh
git add cli/build.ts
git commit -m "feat(cli): add darwin-arm64 build script"
```

---

## Task 9: Phase A acceptance + final commit

- [x] **Step 1: Run the full test suite**

```sh
cd cli && bun test
```

Expected: 21 tests pass / 0 fail across `errors.test.ts` (4), `output.test.ts` (6 — includes the details-omitted/non-Error coverage follow-up), and `eval.test.ts` (11 — includes the extracted-classifier coverage follow-up).

- [x] **Step 2: Run the full typecheck**

```sh
cd cli && bun run typecheck
```

Expected: no errors.

- [x] **Step 3: Run the acceptance script end-to-end**

Run each of these from the repo root and verify the listed expectations:

| Command | Expectation |
|---|---|
| `cli/dist/wdttg-obsidian-darwin-arm64 --version` | `0.1.0` |
| `cli/dist/wdttg-obsidian-darwin-arm64 --help` | shows `vault` and `entry` subcommands |
| `cli/dist/wdttg-obsidian-darwin-arm64 vault list` | JSON array including `where-did-the-time-go-vault` |
| `cli/dist/wdttg-obsidian-darwin-arm64 vault status --vault where-did-the-time-go-vault` | plugin loaded, version printed |
| `cli/dist/wdttg-obsidian-darwin-arm64 entry list --vault where-did-the-time-go-vault --month 2026-01` | non-empty JSON array |
| `cli/dist/wdttg-obsidian-darwin-arm64 entry list --vault where-did-the-time-go-vault --today` | JSON array |
| `cli/dist/wdttg-obsidian-darwin-arm64 entry list --vault where-did-the-time-go-vault --month bogus`; echo $? | stderr USAGE envelope, exit `2` |
| `cli/dist/wdttg-obsidian-darwin-arm64 entry get --vault where-did-the-time-go-vault --start "1999-01-01 00:00" --end "1999-01-01 01:00"`; echo $? | stderr NOT_FOUND envelope, exit `4` |

If any row fails, **do not commit**. Fix the underlying bug, re-run tests + the offending command, and only then proceed.

- [x] **Step 4: Final commit / branch wrap-up**

If everything passes, the prior commits already cover all of Phase A. Optionally add a summary commit on the changelog or move on to Phase B planning.

If a follow-up fix was needed during acceptance, commit it now with a clear message tied to the failing row, then re-run Step 3 before declaring Phase A done.

---

## What's not in Phase A (so the executor doesn't go off-script)

- Other build targets (`bun-darwin-x64`, `bun-linux-x64`, `bun-linux-arm64`) — Phase D.
- `--output table|yaml|csv` — Phase C.
- `--dry-run` printing (the flag is honored in `evalInObsidian`, but no commands expose it yet) — Phase B.
- `entry add/update/delete`, `entry now`, `client/project/activity` CRUD — Phase B and C.
- Reports — Phase C.
- In-plugin installer settings panel + `cli` settings key — Phase D.
- GitHub Actions changes — Phase D.
- Integration tests under `cli/tests/integration/` — Phase E.
