# owdttg CLI

Experimental CLI companion to the *Where Did The Time Go* Obsidian plugin, built on the new Obsidian CLI.

- Plugin (Obsidian community): <https://community.obsidian.md/account/plugins/where-did-the-time-go>
- Plugin source: <https://github.com/plattnum/where-did-the-time-go>

## Install

### macOS / Linux — installer script

```sh
curl --proto '=https' --tlsv1.2 -LsSf \
  https://github.com/plattnum/o-wdttg-cli/releases/latest/download/owdttg-installer.sh | sh
```

Detects your platform (`darwin`/`linux` × `arm64`/`x64`), downloads the matching binary from the latest release, and installs it to `$HOME/.local/bin/owdttg`. Override the destination with `OWDTTG_INSTALL_DIR`. On macOS the installer also strips the Gatekeeper quarantine attribute so the binary runs without a warning (see [Security & first-run notes](#security--first-run-notes) below).

### Direct download

Grab the binary for your platform from the [latest GitHub Release](https://github.com/plattnum/o-wdttg-cli/releases/latest), `chmod +x`, and put it on your `PATH`. Windows users: download `owdttg-windows-x64.exe`.

### From source

```sh
git clone https://github.com/plattnum/o-wdttg-cli
cd o-wdttg-cli
bun install --frozen-lockfile
bun run build           # writes dist/owdttg-<os>-<arch>
```

Building locally sidesteps every signing/quarantine consideration below — the binary is produced on your own machine and never carries a "downloaded" mark.

## Security & first-run notes

These prebuilt binaries are **not signed with an Apple Developer ID or a Microsoft Authenticode certificate.** Each platform handles unsigned binaries differently:

- **macOS** — The binary is *ad-hoc signed* at build time, which is enough to exec, but downloaded files get tagged with `com.apple.quarantine` and Gatekeeper refuses to launch them on first run. The installer script removes the attribute for you. If you downloaded the binary directly:
  ```sh
  xattr -d com.apple.quarantine ./owdttg-darwin-arm64
  ```
  Alternatively, right-click → **Open** the first time and confirm the warning. Ad-hoc signing does *not* prove origin — it just makes the kernel accept the binary on hardened systems.
- **Windows** — `owdttg-windows-x64.exe` has no Authenticode signature, so SmartScreen shows **"Windows protected your PC"** on first run. Click **More info → Run anyway**. SmartScreen reputation improves silently as more people download the same file, but the only way to skip the warning entirely is to build from source (or to ship a code-signing certificate, which this project does not).
- **Linux** — No platform-level signing convention. `chmod +x` and run.

If you'd rather not trust prebuilt binaries from a personal GitHub account: **build from source** (three commands above). The release workflow at [`.github/workflows/release.yml`](.github/workflows/release.yml) is the same recipe — auditable end to end, no hidden steps.

## Prerequisites

Once installed, the CLI needs the following at *runtime*:

- Obsidian desktop with the `obsidian` CLI available on `PATH`.
- The *Where Did The Time Go* plugin enabled in the target vault.
- Obsidian must be **running** during CLI invocations — the CLI shells out to `obsidian eval`.

## Commands

Vault and status:

```sh
owdttg vault list
owdttg vault status --vault <name>
```

Entry reads:

```sh
owdttg entry list   --vault <name> --today
owdttg entry list   --vault <name> --month YYYY-MM
owdttg entry list   --vault <name> --from YYYY-MM-DD --to YYYY-MM-DD
owdttg entry list   --vault <name> --today --client <id> --project <id> --activity <id>
owdttg entry get    --vault <name> --start "YYYY-MM-DD HH:mm" --end "YYYY-MM-DD HH:mm"
```

Entry writes:

```sh
owdttg entry add    --vault <name> \
  --start "YYYY-MM-DD HH:mm" --end "YYYY-MM-DD HH:mm" \
  --client <id> [--project <id>] [--activity <id>] \
  [--description "text"] [--linked-note "[[Wikilink]]"]

owdttg entry update --vault <name> \
  --start "YYYY-MM-DD HH:mm" --end "YYYY-MM-DD HH:mm" \
  [--new-start "..."] [--new-end "..."] \
  [--client <id>] [--project <id>] [--activity <id>] \
  [--description "..."] [--linked-note "..."]

owdttg entry delete --vault <name> \
  --start "YYYY-MM-DD HH:mm" --end "YYYY-MM-DD HH:mm"

owdttg entry now    --vault <name> --client <id> \
  [--project <id>] [--activity <id>] [--description "..."] [--linked-note "..."]
  # start = end of the most recent entry today; end = now (rounded down to 5 min)
```

## Globals

These work on either side of the subcommand:

```sh
owdttg --vault <name> --verbose entry list --today
owdttg entry list --vault <name> --today --verbose

# Output format: json (default) or table (terminal-friendly)
owdttg --output table vault list
owdttg entry list --vault <name> --today --output table
```

`WDTTG_VAULT=<name>` is honored as a default for `--vault`.

## Output and exit codes

- stdout: JSON (pretty-printed) on success by default. `--output table` produces a terminal-friendly column or `field=value` table instead.
- stderr: single-line JSON envelope `{"error": "...", "code": "OVERLAP|CONFLICT|NOT_FOUND|USAGE|RUNTIME", "details"?: ...}` on failure. Error envelopes are always JSON regardless of `--output`.
- Exit codes: `0` success, `1` runtime/transport, `2` usage, `3` overlap or conflict, `4` not found.
