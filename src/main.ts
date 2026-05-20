#!/usr/bin/env bun
import { Command, CommanderError } from "commander";
import { CliError, exitCodeFor, type ErrorCode } from "./errors.ts";
import { renderError } from "./format.ts";
import { registerVaultCommand } from "./commands/vault.ts";
import { registerEntryCommand } from "./commands/entry.ts";
import pkg from "../package.json" with { type: "json" };

const program = new Command();
program
  .name("wdttg-obsidian")
  .description("CLI companion to the Where Did The Time Go Obsidian plugin")
  .version(pkg.version, "-V, --version")
  .option("--vault <name>", "vault name (overrides WDTTG_VAULT)")
  .option("--verbose", "log eval timings to stderr")
  .option("--output <fmt>", "output format: json (default) or table", "json")
  .exitOverride()
  .configureOutput({ writeErr: () => {} });

program.configureHelp({ showGlobalOptions: true });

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
