import { Command } from "commander";
import { CliError } from "../errors.ts";
import { evalInObsidian, resolveVault } from "../eval.ts";
import { render } from "../format.ts";
import type { GlobalOpts } from "../types.ts";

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
    .action(async (_localOpts, cmd) => {
      const globals = cmd.optsWithGlobals() as GlobalOpts;
      const t0 = performance.now();
      const vaults = await listKnownVaults();
      if (globals.verbose) {
        console.error(`[verbose] obsidian vaults verbose took ${Math.round(performance.now() - t0)}ms`);
      }
      process.stdout.write(render(vaults, { format: globals.output ?? "json" }) + "\n");
    });

  vault
    .command("status")
    .description("Check Obsidian + plugin reachability for the targeted vault")
    .action(async (_localOpts, cmd) => {
      const opts = cmd.optsWithGlobals() as GlobalOpts;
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
      process.stdout.write(render(result, { format: opts.output ?? "json" }) + "\n");
    });
}
