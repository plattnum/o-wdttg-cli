# wdttg-obsidian CLI

CLI companion to the *Where Did The Time Go* Obsidian plugin.

Status: Phase B + `--output table` (v0.3.0) — `vault list/status`, `entry list/get/add/update/delete/now` with json/table output. See `docs/superpowers/specs/2026-05-19-wdttg-obsidian-cli-design.md` for the full design and `docs/superpowers/plans/` for phase-by-phase implementation history.

## Prerequisites

- Obsidian desktop (with the `obsidian` CLI available on `PATH`).
- The *Where Did The Time Go* plugin enabled in the target vault.
- Obsidian must be **running** during CLI invocations — the CLI shells out to `obsidian eval`.

## Quick start (dev)

```sh
cd cli
bun install
bun run build           # writes dist/wdttg-obsidian-darwin-arm64 (ad-hoc signed)
./dist/wdttg-obsidian-darwin-arm64 --version    # 0.3.0
```

## Commands

Vault and status:

```sh
wdttg-obsidian vault list
wdttg-obsidian vault status --vault <name>
```

Entry reads:

```sh
wdttg-obsidian entry list   --vault <name> --today
wdttg-obsidian entry list   --vault <name> --month YYYY-MM
wdttg-obsidian entry list   --vault <name> --from YYYY-MM-DD --to YYYY-MM-DD
wdttg-obsidian entry list   --vault <name> --today --client <id> --project <id> --activity <id>
wdttg-obsidian entry get    --vault <name> --start "YYYY-MM-DD HH:mm" --end "YYYY-MM-DD HH:mm"
```

Entry writes:

```sh
wdttg-obsidian entry add    --vault <name> \
  --start "YYYY-MM-DD HH:mm" --end "YYYY-MM-DD HH:mm" \
  --client <id> [--project <id>] [--activity <id>] \
  [--description "text"] [--linked-note "[[Wikilink]]"]

wdttg-obsidian entry update --vault <name> \
  --start "YYYY-MM-DD HH:mm" --end "YYYY-MM-DD HH:mm" \
  [--new-start "..."] [--new-end "..."] \
  [--client <id>] [--project <id>] [--activity <id>] \
  [--description "..."] [--linked-note "..."]

wdttg-obsidian entry delete --vault <name> \
  --start "YYYY-MM-DD HH:mm" --end "YYYY-MM-DD HH:mm"

wdttg-obsidian entry now    --vault <name> --client <id> \
  [--project <id>] [--activity <id>] [--description "..."] [--linked-note "..."]
  # start = end of the most recent entry today; end = now (rounded down to 5 min)
```

## Globals

These work on either side of the subcommand:

```sh
wdttg-obsidian --vault <name> --verbose entry list --today
wdttg-obsidian entry list --vault <name> --today --verbose

# Output format: json (default) or table (terminal-friendly)
wdttg-obsidian --output table vault list
wdttg-obsidian entry list --vault <name> --today --output table
```

`WDTTG_VAULT=<name>` is honored as a default for `--vault`.

## Output and exit codes

- stdout: JSON (pretty-printed) on success by default. `--output table` produces a terminal-friendly column or `field=value` table instead.
- stderr: single-line JSON envelope `{"error": "...", "code": "OVERLAP|CONFLICT|NOT_FOUND|USAGE|RUNTIME", "details"?: ...}` on failure. Error envelopes are always JSON regardless of `--output`.
- Exit codes: `0` success, `1` runtime/transport, `2` usage, `3` overlap or conflict, `4` not found.
