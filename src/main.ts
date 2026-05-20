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
