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
