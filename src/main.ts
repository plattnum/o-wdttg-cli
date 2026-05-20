#!/usr/bin/env bun
import { Command } from "commander";
import { CliError, exitCodeFor, type ErrorCode } from "./errors.ts";
import { renderError } from "./output.ts";
import { registerVaultCommand } from "./commands/vault.ts";
import { registerEntryCommand } from "./commands/entry.ts";

const program = new Command();
program
  .name("wdttg-obsidian")
  .description("CLI companion to the Where Did The Time Go Obsidian plugin")
  .version("0.1.0", "-V, --version");

registerVaultCommand(program);
registerEntryCommand(program);

program.parseAsync(process.argv).catch((err: unknown) => {
  const stderrLine = renderError(err);
  process.stderr.write(stderrLine + "\n");
  const code: ErrorCode =
    err instanceof CliError ? err.code : "RUNTIME";
  process.exit(exitCodeFor(code));
});
