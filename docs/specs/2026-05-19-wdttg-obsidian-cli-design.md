# wdttg-obsidian CLI — Design

**Date:** 2026-05-19
**Status:** Design ready for implementation
**Source:** Refined from `zz-obsidian-vault/wdttg-obsidian-cli-spec.md` (personal vault working copy) with codebase-verified corrections.

A standalone CLI companion to the *Where Did The Time Go* Obsidian plugin. Drives the plugin from a terminal: create, read, update, and delete time entries (and clients/projects/activities) through the plugin's own API, with the running Obsidian instance as the single source of truth.

> Target platforms: macOS (arm64, x64), Linux (x64, arm64). No Windows.

---

## 1. Goal

One binary, `wdttg-obsidian`, that:

- Exposes every meaningful WDTTG operation as a structured CLI subcommand.
- Speaks **only** to the plugin via `obsidian eval` — never reads or writes vault markdown files directly.
- Returns JSON by default (machine-friendly), tables on a tty (human-friendly).
- Ships as a single static executable, installable from inside the plugin's settings UI with one click.

The CLI complements the plugin; it does not replace the Rust `wdttg-tui` file-mode tool. Users who run Obsidian use this. Users who don't, use `wdttg-tui`.

---

## 2. Non-goals

- **No direct vault file access.** Every read and every write routes through `obsidian eval` → plugin API. Bypassing the plugin reintroduces the cache-divergence and two-writer problem this CLI exists to solve.
- **No MCP server.** A CLI is sufficient; agents shell out via their existing Bash/exec tools. If MCP is ever desired later, a thin wrapper shells out to this CLI.
- **No daemon / long-running mode.** Each invocation is independent. Per-call `obsidian eval` cost (~170ms warm) is acceptable.
- **No support for Obsidian not running.** If Obsidian isn't up, the CLI errors with a clear "start Obsidian" message and exits non-zero.
- **No invoice generation in v1.** Stays in the plugin UI.
- **No Windows in v1.** macOS + Linux only.

---

## 3. Architecture

```
   ┌────────────────────────────┐
   │   user / agent / script    │
   └────────────┬───────────────┘
                │  argv + stdin/stdout/stderr
   ┌────────────▼───────────────┐
   │   wdttg-obsidian (Bun)     │
   │  - arg parsing             │
   │  - JSON I/O                │
   │  - eval payload composer   │
   └────────────┬───────────────┘
                │  spawn: obsidian [vault=X] eval code="..."
   ┌────────────▼───────────────┐
   │   Obsidian (main process)  │
   │   ↓                        │
   │   app.plugins.plugins[…]   │
   │   .dataManager.*           │
   │   .settings.*              │
   └────────────────────────────┘
```

- **Language:** Bun (TypeScript). Same language as the eval payloads, ~15ms startup, single-binary build via `bun build --compile`.
- **Transport:** Spawn `obsidian eval code="<js>"` per call. The Obsidian CLI passes JS as a single argv slot (no `--stdin` mode exists — see §4.1). Bun's `spawn` handles argv escaping.
- **No persistent state.** No config files, no caches. Vault discovered fresh each invocation (or pinned via `--vault` / env var).

---

## 4. Verified facts about the dependencies

This section captures facts established by exploring the local environment on 2026-05-19. They differ from the original spec assumptions and the rest of this document is written against the verified reality.

### 4.1 The Obsidian CLI (`obsidian` v1.12.7 installer)

- **Eval form:** `obsidian eval code='<javascript>'`. **No `--stdin` mode**. JS payload is one argv slot.
- **Vault selector:** `vault=<name>` is a global option (note the `=`, no `--` prefix). Order: `obsidian vault=<name> <command> <args>`.
- **`obsidian vaults`** lists vault names; `obsidian vaults verbose` adds paths. **No `--current` flag** — there is no concept of "the active vault from CLI's perspective". The user must pick one (or default rules apply, see §8).
- **Stdout shape:** Eval prints `=> <result>\n`. The CLI must strip the `=> ` prefix from the result line.
- **Stderr noise:** Obsidian prints log lines like `Loading updated app package …` and `Your Obsidian installer is out of date.` to stderr. The CLI must discard stderr from `obsidian eval` (or log it under `--verbose`).
- **Plugin reachable:** `app.plugins.plugins["where-did-the-time-go"]` resolves to the loaded plugin instance. `plugin.dataManager` and `plugin.settings` are exposed. Verified end-to-end with `obsidian vault=where-did-the-time-go-vault eval code='JSON.stringify({plugin: !!app.plugins.plugins["where-did-the-time-go"], dm: !!app.plugins.plugins["where-did-the-time-go"]?.dataManager})'` → `{"plugin":true,"dm":true}`.

### 4.2 Plugin API surface (verified against `src/data/DataManager.ts`, `src/types.ts`, `main.ts`)

**Reads** (all return `Promise<…>`):

| Method | Returns | Notes |
|---|---|---|
| `loadMonth(monthStr)` | `Promise<ParsedMonth>` | |
| `loadDateRange(start, end)` | `Promise<TimeEntry[]>` | |
| `loadEntriesForDate(date)` | `Promise<TimeEntry[]>` | |
| `loadTodayEntries()` | `Promise<TimeEntry[]>` | |
| `getAllProjects()` | `Promise<string[]>` | |
| `findOverlaps(start, end, exclude?)` | `Promise<{startOverlap, endOverlap, encompassedEntry}>` | **Object, not array.** CLI flattens to an array of present overlaps. |
| `getAllTags()` | `string[]` | **Deprecated, returns `[]`. Omit from CLI surface.** |

**Writes:**

| Method | Returns | Notes |
|---|---|---|
| `createEntry(entry)` | `Promise<TimeEntry>` | `entry: Omit<TimeEntry, 'lineNumber' \| 'durationMinutes' \| 'startDateTime' \| 'endDateTime'>`. Throws `Entry overlaps with an existing time entry` on overlap. |
| `updateEntry(oldEntry, newPartial)` | `Promise<TimeEntry>` | `oldEntry` must be a full `TimeEntry` (CLI loads it first by identity). Same overlap throw. |
| `deleteEntry(entry)` | `Promise<void>` | Takes full `TimeEntry`. |

**TimeEntry shape** (`src/types.ts:8–35`):

Required: `date` (`YYYY-MM-DD`), `start` and `end`, `description`, `client`.
Optional: `project`, `activity`, `linkedNote`.
Computed (do not pass on input): `startDateTime`, `endDateTime`, `durationMinutes`, `lineNumber`.

**Asymmetry to know about:** on **input** to `createEntry`/`updateEntry`, `start`/`end` must be full `"YYYY-MM-DD HH:mm"` strings (the plugin's `TableParser.parseDateTime` requires the full form). But entries returned from `loadMonth`/`loadDateRange`/`loadEntriesForDate` carry `start`/`end` as **`HH:mm` only** (formatted off `startDateTime`). Identity comparisons for `entry get/update/delete` therefore go through the `startDateTime`/`endDateTime` Date timestamps, not the string fields.

**Settings shape** (`src/types.ts:120–155`):

- `settings.clients: Client[]` — full shape includes `id`, `name`, `color`, `archived`, `rate`, `currency`, optional `address`, `email`, `taxId`, `paymentTerms`, `notes`.
- `settings.projects: Project[]` — flat array, each project carries `clientId`. Filter by client at query time.
- `settings.activities: Activity[]` — same flat shape, keyed by `clientId`.

**Plugin id:** `"where-did-the-time-go"` (manifest).

**Settings persistence:** `await plugin.saveSettings()` writes to `data.json`.

### 4.3 Deviations from the original spec (and how this design addresses them)

| Original spec said | Reality | This design's response |
|---|---|---|
| `obsidian eval --stdin` with JS piped to stdin | `obsidian eval code='<js>'` (argv) | All eval payloads passed via argv. Bun spawn handles escaping; no shell heredoc. |
| `obsidian vaults list --current` | `obsidian vaults` / `obsidian vaults verbose`, no `--current` | Vault resolution uses `--vault` flag / env var / single-vault default; if multiple vaults, CLI errors with the list. |
| `obsidian eval --vault X` | `obsidian vault=X eval code='...'` | Helper emits `vault=<name>` as a positional option before `eval`. |
| Overlap error text: `Entry overlaps with existing entry...` | `Entry overlaps with an existing time entry` | CLI regex updated. |
| TimeEntry has `notes` field | No `notes` field; `description` is the free text; `linkedNote` is the wikilink | **`--notes` removed** from the CLI surface. Free text goes in `--description`. Optional `--linked-note "[[Path]]"` flag wires `linkedNote`. |
| `getAllTags()` is useful | Deprecated, returns `[]` | Removed from the CLI surface. |
| `findOverlaps` returns `TimeEntry[]` | Returns `{startOverlap, endOverlap, encompassedEntry}` | CLI normalizes to a flat array of present overlaps for display. The plugin's own overlap throw in `createEntry`/`updateEntry` remains the source of truth — the CLI's pre-check is advisory only. |
| `entry update` was implied to be simple | `updateEntry(old, partial)` requires the full old entry | CLI's `entry update --start X --end Y …` first looks up the old entry by `(date, start, end)` via `loadEntriesForDate`, then calls `updateEntry`. Same for `entry delete`. |

---

## 5. Command surface

### 5.1 Conventions

- **Noun-verb structure** — `wdttg-obsidian <resource> <verb> [flags]`.
- **Hierarchical help** — `--help` at every level; `-h` short form.
- **Long flags primary**; short flags for the common ones.
- **Dates** are `YYYY-MM-DD HH:mm` (matches plugin storage rule).
- **Months** are `YYYY-MM`.
- **Stable flag names** across resources: `--client`, `--project`, `--activity`, `--description`, `--linked-note`, `--start`, `--end`.

### 5.2 Global flags

| Flag | Default | Meaning |
|---|---|---|
| `--vault <name>` | discovered (see §8) | Vault to target |
| `--output <fmt>` | `json` | `json`, `table` (as of v0.3.0). `yaml` / `csv` are planned but not implemented. |
| `--dry-run` | false | Compose the eval payload, print it, do not execute |
| `--quiet` | false | Suppress non-error stderr |
| `--verbose` | false | Debug info (eval payload, timings) to stderr |
| `--no-overlap-check` | false | Skip the local advisory overlap pre-check (plugin still enforces it) |
| `--help`, `-h` | — | |
| `--version`, `-V` | — | |

### 5.3 Entries

```
wdttg-obsidian entry list      [--month YYYY-MM] [--from YYYY-MM-DD] [--to YYYY-MM-DD]
                               [--today] [--client X] [--project Y] [--activity Z]
wdttg-obsidian entry get        --start "YYYY-MM-DD HH:mm" --end "YYYY-MM-DD HH:mm"
wdttg-obsidian entry add        --start ... --end ... --client X
                               [--project Y] [--activity Z]
                               [--description "..."] [--linked-note "[[Path]]"]
wdttg-obsidian entry update     --start ... --end ...            # identity
                               [--new-start ...] [--new-end ...]
                               [--client ...] [--project ...] [--activity ...]
                               [--description ...] [--linked-note ...]
wdttg-obsidian entry delete     --start ... --end ...

# Convenience
wdttg-obsidian entry now        --client X [--project Y] [--activity Z]
                               [--description ...]
                               # creates entry from rounded-down end of last gap → now
```

Identity is the `(startDateTime, endDateTime)` Date timestamp pair, derived from `--start`/`--end` (a `YYYY-MM-DD HH:mm` string per side). The plugin stores `start`/`end` as `HH:mm` only on read (§4.3), so string comparison would fail for cross-midnight entries — see §7.4. The CLI never synthesizes a separate entry ID.

`entry stop` from the original spec is deferred — the plugin has no concept of an open-ended entry yet.

### 5.4 Clients

```
wdttg-obsidian client list      [--include-archived]
wdttg-obsidian client get        --id X
wdttg-obsidian client add        --id X --name "..." [--color #hex] [--rate N] [--currency USD]
                                [--address "..."] [--email "..."] [--tax-id "..."]
                                [--payment-terms "..."] [--notes "..."]
wdttg-obsidian client update     --id X [...same fields...]
                                [--archived true|false]
wdttg-obsidian client delete     --id X [--cascade]
```

CLI guards before each mutation:
- `add` — refuse if `id` already exists in `settings.clients`.
- `update` — refuse if `id` not found.
- `delete` — refuse if any projects, activities, or `TimeEntry` rows reference this client. `--cascade` overrides (deletes them too).

### 5.5 Projects

```
wdttg-obsidian project list     [--client X] [--include-archived]
wdttg-obsidian project add       --client X --id Y --name "..." [--color #hex]
                                [--rate-override N]
wdttg-obsidian project update    --client X --id Y [--name ...] [--color ...]
                                [--rate-override ...] [--archived true|false]
wdttg-obsidian project delete    --client X --id Y
```

Projects live in `settings.projects[]` as a flat array with `clientId`. Identity in CLI commands is `(clientId, id)` — `id` is documented as a slug but not enforced globally unique; keying by `(clientId, id)` is unambiguous and matches the original spec.

### 5.6 Activities

```
wdttg-obsidian activity list    [--client X]
wdttg-obsidian activity add      --client X --id Y --name "..." [--color #hex]
wdttg-obsidian activity update   --client X --id Y [--name ...] [--color ...]
wdttg-obsidian activity delete   --client X --id Y
```

Activities are `Activity[]` with `clientId` (same shape pattern as projects). No `archived` field in the current `Activity` type — `update` omits `--archived`.

### 5.7 Reports

```
wdttg-obsidian report day        --date YYYY-MM-DD                    [--client X] ...
wdttg-obsidian report week       --start YYYY-MM-DD                   [--client X] ...
wdttg-obsidian report month      --month YYYY-MM                      [--client X] ...
wdttg-obsidian report range      --from YYYY-MM-DD --to YYYY-MM-DD    [--client X] ...
```

Output shape (JSON):

```json
{
  "range": { "from": "YYYY-MM-DD", "to": "YYYY-MM-DD" },
  "totals": {
    "minutes": 7200,
    "hours": 120.0,
    "by_client": { "acme": 4800, "umbrella-corporation": 2400 },
    "by_project": { },
    "by_activity": { }
  },
  "entries": [ ]
}
```

Aggregation happens **inside the eval payload** so only one round-trip is required regardless of range size.

### 5.8 Vault / status

```
wdttg-obsidian vault status      # Obsidian running? plugin loaded? vault name + path + plugin version
wdttg-obsidian vault list        # all vaults known to Obsidian (delegates to `obsidian vaults verbose`)
wdttg-obsidian vault open        # focus Obsidian (`obsidian open vault=<name>`)
```

`vault status` is the smoke-test command. Exit 0 only if Obsidian is up, plugin is loaded, and the vault is targetable. Includes the plugin version it sees, so version drift between CLI and plugin is visible.

---

## 6. Output, exit codes, error model

### 6.1 Streams

- **stdout** — primary data (JSON by default; other shapes via `--output`).
- **stderr** — human messages, warnings, debug. Never machine-parsed.
- **stderr on error** — single-line JSON envelope: `{"error":"...","code":"OVERLAP","details":{...}}`.

### 6.2 Exit codes

| Code | Meaning |
|---|---|
| 0 | Success |
| 1 | Runtime error (Obsidian not running, eval timed out, plugin not loaded) |
| 2 | Usage error (bad flags, missing required arg) |
| 3 | Validation / conflict (overlap, duplicate id, cascade-required) |
| 4 | Not found (no such entry / client / project / activity) |

### 6.3 Error mapping

| Plugin throw | CLI code | Regex |
|---|---|---|
| `Entry overlaps with an existing time entry` | 3 OVERLAP | `/overlaps with an existing/i` |
| `Invalid datetime format. Expected "YYYY-MM-DD HH:mm"…` | 2 USAGE | `/invalid datetime format/i` |
| `Time tracking folder ... does not exist` | 1 RUNTIME | `/folder.*does not exist/i` |
| Plugin not loaded (CLI-side check) | 1 RUNTIME | — |
| `Client/Project/Activity '...' already exists` (CLI guard) | 3 CONFLICT | — |
| `Client/Project/Activity '...' not found` (CLI guard) | 4 NOT_FOUND | — |
| any other `Error` | 1 RUNTIME (message preserved) | — |

---

## 7. The `obsidian eval` invocation pattern

Each subcommand composes a self-contained JS payload, passes it via `code=<javascript>`, parses the response.

### 7.1 Payload contract

The eval script ends with a `JSON.stringify({ok, data} | {ok:false, error, code})`. The CLI reads the last line of stdout, strips the `=> ` prefix, parses the JSON envelope.

```ts
// cli/src/eval.ts
export async function evalInObsidian<T>(script: string, vault: string): Promise<T> {
  const wrapped = `
    (async () => {
      try {
        const plugin = app.plugins.plugins["where-did-the-time-go"];
        if (!plugin) throw new Error("Plugin not loaded");
        const dm = plugin.dataManager;
        const settings = plugin.settings;
        const result = await (async () => { ${script} })();
        return JSON.stringify({ ok: true, data: result });
      } catch (e) {
        const msg = e?.message ?? String(e);
        let code = "RUNTIME";
        if (/overlaps with an existing/i.test(msg)) code = "OVERLAP";
        else if (/already exists/i.test(msg)) code = "CONFLICT";
        else if (/not found/i.test(msg)) code = "NOT_FOUND";
        else if (/invalid datetime/i.test(msg)) code = "USAGE";
        return JSON.stringify({ ok: false, error: msg, code });
      }
    })()
  `;

  const proc = Bun.spawn(
    ["obsidian", `vault=${vault}`, "eval", `code=${wrapped}`],
    { stdout: "pipe", stderr: "pipe" }
  );
  const [out, err, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (exitCode !== 0) {
    throw new CliError(`obsidian CLI exited ${exitCode}: ${err.trim()}`, "RUNTIME");
  }
  // Last line of stdout is "=> <json>"; strip the prefix.
  const lastLine = out.trim().split("\n").pop() ?? "";
  const m = lastLine.match(/^=> (.*)$/);
  if (!m) throw new CliError(`unexpected obsidian eval output: ${out}`, "RUNTIME");
  const env = JSON.parse(m[1]);
  if (!env.ok) throw new CliError(env.error, env.code);
  return env.data as T;
}
```

### 7.2 Example: `entry add`

```ts
const data = await evalInObsidian<TimeEntry>(`
  return await dm.createEntry({
    date: ${JSON.stringify(deriveDateFromStart(args.start))},
    start: ${JSON.stringify(args.start)},
    end: ${JSON.stringify(args.end)},
    client: ${JSON.stringify(args.client)},
    project: ${JSON.stringify(args.project ?? "")},
    activity: ${JSON.stringify(args.activity ?? "")},
    description: ${JSON.stringify(args.description ?? "")},
    linkedNote: ${JSON.stringify(args.linkedNote ?? "")}
  });
`, vault);
```

`JSON.stringify` on each value handles all escaping. No heredoc/quoting bugs possible.

### 7.3 Example: `client add` (direct settings mutation, with invariant guards)

```ts
const data = await evalInObsidian(`
  const c = ${JSON.stringify(newClient)};
  if (settings.clients.some(x => x.id === c.id)) {
    throw new Error("Client id '" + c.id + "' already exists");
  }
  settings.clients.push(c);
  await plugin.saveSettings();
  return c;
`, vault);
```

### 7.4 Example: `entry update` (load-then-update)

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

---

## 8. Vault selection

Resolution order, first match wins:

1. `--vault <name>` flag
2. `WDTTG_VAULT` env var
3. The vault returned by `obsidian vaults` if exactly one is listed and exactly one has `app.plugins.plugins["where-did-the-time-go"]` loaded (verified via a probe eval against each name)
4. Error: `Multiple vaults open or matching plugin not found. Pass --vault <name>. Available: …`

**Known limitation:** `obsidian` selects vaults by name; if two vaults share the same display name (the user currently has two `where-did-the-time-go-vault` entries — one in the repo, one under `~/repos/obsidian-vaults/`), the CLI cannot disambiguate. `vault status` prints all matches with their paths and instructs the user to rename one. This is a constraint of the Obsidian CLI, not the wdttg CLI.

---

## 9. Performance

| Op | Direct file mode (Rust) | This CLI (Bun + eval) |
|---|---|---|
| Single read (`entry list`) | ~1ms | ~185ms (15ms Bun + 170ms eval) |
| Single write (`entry add`) | ~5ms | ~185ms |
| Bulk read (12 months) | ~12ms | ~185ms (one eval, batched) |
| Cold (Obsidian not running) | n/a | error out, ~50ms |

The 170ms eval cost dominates. Two implications:

- **Batch within one eval where possible.** `report range` covering 6 months sends one eval that calls `loadDateRange` once. Composer is responsible for batching.
- **Bun startup (~15ms) is invisible** at this scale. No reason to consider faster languages.

For an agent making 10 calls in a row, total wall time is ~1.7s. Acceptable.

---

## 10. Build & distribution

### 10.1 Build

```sh
bun build cli/src/main.ts --compile --target=bun-darwin-arm64 --outfile cli/dist/wdttg-obsidian-darwin-arm64
bun build cli/src/main.ts --compile --target=bun-darwin-x64   --outfile cli/dist/wdttg-obsidian-darwin-x64
bun build cli/src/main.ts --compile --target=bun-linux-x64    --outfile cli/dist/wdttg-obsidian-linux-x64
bun build cli/src/main.ts --compile --target=bun-linux-arm64  --outfile cli/dist/wdttg-obsidian-linux-arm64
```

Each output is a single self-contained binary (~50–80MB, includes the Bun runtime). No npm install on the user's machine.

### 10.2 Release artifacts

The existing `.github/workflows/release.yml` only attests the plugin (`main.js`, `manifest.json`, `styles.css`). It is extended to also:

1. Install Bun.
2. Build the four CLI targets.
3. Generate `wdttg-obsidian-checksums.txt` (SHA-256 for each binary).
4. Attest CLI binaries via `actions/attest-build-provenance` (separate `subject-path`).
5. Upload all four binaries + checksums alongside the plugin artifacts in the same draft release.

Cross-target compilation works from `ubuntu-latest`: Bun's `--compile --target=…` is a cross-compiler. No matrix needed.

Versioning of the CLI tracks the plugin version. CLI v1.1.0 is compatible with plugin v1.1.0+.

### 10.3 Manual install (advanced users)

```sh
curl -L -o ~/.local/bin/wdttg-obsidian \
  https://github.com/plattnum/where-did-the-time-go/releases/latest/download/wdttg-obsidian-darwin-arm64
chmod +x ~/.local/bin/wdttg-obsidian
```

---

## 11. In-plugin installer (one-click install from Obsidian)

A new "CLI integration" section in the plugin settings panel. Lets users install / update / uninstall the binary without leaving Obsidian.

### 11.1 UI

```
┌─ CLI integration ────────────────────────────────────────────────┐
│                                                                   │
│ Status: Not installed                              [Install CLI]  │
│                                                                   │
│ Install location: ~/.local/bin/wdttg-obsidian                     │
│ Platform detected: macOS arm64                                    │
│                                                                   │
│ ⚠ ~/.local/bin is not in your PATH. Add this to your shell rc:   │
│   export PATH="$HOME/.local/bin:$PATH"                            │
│                                                                   │
└───────────────────────────────────────────────────────────────────┘
```

After successful install:

```
│ Status: Installed (v1.1.0)              [Update] [Uninstall]      │
│ Verified SHA-256: 4a8f…3d2c                                       │
│ Installed at: /Users/jane/.local/bin/wdttg-obsidian               │
```

If a newer release exists than the installed version, "Update" highlights.

### 11.2 Behavior

1. **Detect platform** — `process.platform` + `process.arch` → asset name.
2. **Fetch latest release** — `requestUrl({ url: "https://api.github.com/repos/plattnum/where-did-the-time-go/releases/latest" })`.
3. **Download asset** — `requestUrl({ url: asset.browser_download_url })` → `ArrayBuffer`.
4. **Download checksums** — fetch `wdttg-obsidian-checksums.txt`, find expected SHA for this asset.
5. **Verify** — compute SHA-256 of downloaded buffer with `crypto.subtle.digest`. Reject mismatch with a clear error; do not write.
6. **Write** — Node's `fs/promises` (available to plugins). Write to `~/.local/bin/wdttg-obsidian`. Create the directory if missing.
7. **chmod +x** — `fs.chmod(path, 0o755)`.
8. **Verify install** — spawn binary with `--version` (via `child_process.execFile`), confirm output matches expected version.
9. **PATH check** — read `process.env.PATH`, see if `~/.local/bin` is present. If not, surface the warning shown above.
10. **Notice** — Obsidian `Notice` on success: "wdttg-obsidian CLI installed."

### 11.3 Safety

- **Only allow writes to `~/.local/bin`** by default. Advanced users can override via a setting (`cliInstallPath`), with a confirmation modal warning about `/usr/local/bin` requiring `sudo`.
- **Never run a downloaded binary unverified.** Checksum mismatch → abort.
- **Never `sudo`** from inside Obsidian. If the user picks a path needing elevation, fail with instructions to install manually.
- **Uninstall** removes the file at the recorded install path only — never traverses or globs.

### 11.4 Update flow

Same as install, plus a backup step: rename existing binary to `.previous` before write, restore on verify failure.

### 11.5 Auto-update prompt — **off by default**

When the plugin starts and detects an installed CLI older than the current plugin version, it does **not** auto-prompt. The `cli.autoUpdate` setting (default `false`) can enable a one-time "update available" notice per session. Rationale: surprise file writes are bad UX. Visible-on-settings "Update" button is sufficient for v1.

### 11.6 Settings keys (new)

Added to `TimeTrackerSettings` and persisted in `data.json`:

```ts
cli: {
  installed: boolean;
  installedVersion: string;
  installPath: string;          // absolute
  installedSha256: string;
  installedAt: string;          // ISO 8601
  autoUpdate: boolean;          // see §11.5
}
```

These keys are managed by the installer; read-only from the user's perspective.

---

## 12. Project layout

```
where-did-the-time-go/
├── src/                          # existing plugin
│   ├── data/
│   ├── invoice/
│   ├── modals/
│   ├── views/
│   ├── utils/
│   ├── cli-installer/            # NEW — installer module + settings section
│   │   ├── CliInstaller.ts       # platform detect, download, verify, write
│   │   ├── CliInstallerSettings.ts  # render the settings panel section
│   │   └── platform.ts
│   ├── settings.ts               # imports + composes CliInstallerSettings
│   └── types.ts
├── cli/                          # NEW — Bun CLI source
│   ├── src/
│   │   ├── main.ts               # entry, arg parser, dispatch
│   │   ├── eval.ts               # obsidian eval helper
│   │   ├── commands/
│   │   │   ├── entry.ts
│   │   │   ├── client.ts
│   │   │   ├── project.ts
│   │   │   ├── activity.ts
│   │   │   ├── report.ts
│   │   │   └── vault.ts
│   │   ├── output.ts             # json/table/yaml/csv formatters
│   │   ├── errors.ts             # CliError, exit codes
│   │   └── types.ts              # shared types mirroring plugin types
│   ├── tests/                    # bun:test
│   ├── build.ts                  # `bun build --compile` driver, all 4 targets
│   ├── package.json
│   └── tsconfig.json
├── docs/
│   ├── superpowers/specs/2026-05-19-wdttg-obsidian-cli-design.md   # this doc
│   └── ...
└── ...
```

Rationale for `cli/` as a sibling of `src/`:

- Independent `package.json` so Bun-specific deps don't leak into the plugin build.
- The plugin's installer code references the CLI version via a shared constant (`cli/package.json` version, read at plugin build time and embedded into `main.js`).

---

## 13. Implementation plan (commit-by-commit)

The original spec proposed 12 commits. For a workable single implementation plan, this design groups them into **five phases**, each independently testable and revertible.

| Phase | Commits | What lands |
|---|---|---|
| **A. CLI scaffold + reads** | A1 `feat(cli): scaffold Bun project under cli/` <br>A2 `feat(cli): obsidian eval helper + vault status` <br>A3 `feat(cli): entry list / get` | Bun project, `wdttg-obsidian` binary builds for darwin-arm64, end-to-end eval round-trip via `vault status`, all read paths (`loadMonth`, `loadDateRange`, `loadEntriesForDate`, `loadTodayEntries`). |
| **B. Entry writes** | B1 `feat(cli): entry add` <br>B2 `feat(cli): entry update / delete` <br>B3 `feat(cli): entry now` | Full entry CRUD. Overlap → exit 3. Update/delete use load-then-mutate identity lookup. |
| **C. Settings CRUD + reports** | C1 `feat(cli): client / project / activity CRUD` <br>C2 `feat(cli): report day/week/month/range` <br>C3 `feat(cli): yaml / csv output formatters` (deferred — see note) | Direct settings mutations with invariant guards (id uniqueness, cascade-on-delete). One-eval batched aggregation. `--output` works for every command. |
| **D. Distribution** | D1 `feat(cli): cross-platform build script + checksums` <br>D2 `ci: extend release.yml to publish CLI binaries` <br>D3 `feat(plugin): CLI installer UI in settings` | Four binaries + `checksums.txt` published on GitHub Releases. Bun cross-compiles all four targets from a single ubuntu runner (no GH Actions matrix). Plugin settings panel installs from the same release. |
| **E. Docs + tests** | E1 `docs(cli): user-facing README and agent prompt snippet` <br>E2 `test(cli): integration suite against the in-repo dev vault` | `cli/README.md` with examples for humans and a paste-ready agent snippet. Integration tests run real `obsidian eval` against `vaults/where-did-the-time-go-vault/`. |

Each phase ends in a state where the binary works for everything implemented so far. Phase A is the **smallest shippable increment** — a working `wdttg-obsidian vault status` + `entry list` is already useful.

> Phase C update (post-publish): `--output table` shipped early in v0.3.0 as part of the read-CLI polish; only `--output yaml|csv` remains in scope for the formatter portion of Phase C. Clients/projects/activities CRUD is deferred until the plugin exposes `DataManager.addClient/updateClient/deleteClient` methods. Reports were dropped from CLI scope per user direction.

---

## 14. Locked design decisions

These are decided. Reopen only with new information.

1. **Entry identity in commands is the `(startDateTime, endDateTime)` Date timestamp pair**, derived from the user's `--start`/`--end` `YYYY-MM-DD HH:mm` inputs. No synthetic IDs. See §4.3 for why string comparison on `start`/`end` is wrong (the plugin returns those as `HH:mm` only on read).
2. **Default output is JSON.** Tables are opt-in via `--output table`. Machine-first; humans can alias to `--output table` in their shell.
3. **Date filters support both `--month YYYY-MM` and `--from / --to` pairs.** Month is sugar for a full-month range.
4. **Reports include both `entries[]` and a `totals` object** in one response.
5. **Install location is `~/.local/bin/wdttg-obsidian`** (XDG-compatible, no sudo). `/usr/local/bin` only via override + confirmation.
6. **Binary verified by SHA-256 from the release's `checksums.txt`.** Mismatch aborts the install.
7. **No `sudo` is ever invoked from inside Obsidian.** If elevation is needed, fail with instructions.
8. **The CLI never touches vault markdown files directly.** Every read and every write goes through `obsidian eval` → plugin API.
9. **No `notes` field on time entries** — `description` carries free text; `linkedNote` carries optional wikilink. CLI's flag is `--linked-note`, not `--notes`.
10. **Auto-update prompt is off by default**, behind a setting.
11. **CSV columns for entries (default):** `date,start,end,duration_minutes,client,project,activity,description`. No `notes`. Configurable later if needed.
12. **Plugin gets `dataManager.addClient/updateClient/deleteClient(opts)` methods** as part of Phase C1, so the CLI calls one method instead of mutating `settings.clients[]` directly. ~30 lines on the plugin side; reuses the same cascade-delete and id-uniqueness invariants that the settings UI relies on. Worth doing in v1 to keep the invariants in one place.

---

## 15. Deferred decisions (track in issues, not v1)

- **Command parity with `wdttg-tui` MCP** — full audit during Phase C. Whatever doesn't map cleanly to plugin APIs is dropped or filed as a plugin enhancement issue.
- **`entry stop`** — needs an "open-ended entry" concept in the plugin first. Not in v1.
- **Multi-vault routing by path** — `obsidian` CLI selects vaults by name only. If users rely on duplicate-named vaults, no fix from our side.
- **Windows support** — out of scope. The Bun target list is intentionally darwin + linux only.

---

## 16. Testing strategy

- **Unit:** `cli/tests/*.test.ts` with `bun:test`. Covers arg parsing, output formatters, eval payload composition (no Obsidian needed).
- **Integration:** Phase E spins up Obsidian against the in-repo `vaults/where-did-the-time-go-vault/` (already used by the plugin's manual dev loop), runs CLI commands, asserts plugin state via subsequent eval reads. Skip in CI if Obsidian isn't installed; run on macOS dev box.
- **Smoke gate before each phase commit:** `wdttg-obsidian vault status` + the new command(s) in that phase against the dev vault. Documented in the phase's commit message body.
