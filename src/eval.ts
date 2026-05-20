import { CliError, type ErrorCode } from "./errors.ts";

const ARROW_PREFIX = "=> ";

/**
 * Wrap a JS snippet in a try/catch envelope suitable for `obsidian eval`.
 *
 * SECURITY: `scriptBody` is interpolated raw into a template literal. Any
 * string values from untrusted input (CLI flags, env vars) MUST be
 * pre-escaped by the caller using `JSON.stringify(value)` before being
 * embedded. The plan's §7.2 / §7.3 / §7.4 examples all follow this pattern.
 *
 * The catch block classifies error messages with a regex chain that
 * mirrors `classifyPluginErrorMessage` — keep them in sync.
 */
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
}

/**
 * Classify a plugin error message into an ErrorCode using the same regex
 * chain that `buildEvalCode` embeds inside the Obsidian eval payload.
 *
 * KEEP IN SYNC: the regex order and patterns here must match the inline
 * chain in `buildEvalCode`. The duplication exists because the inline
 * chain runs inside Obsidian (a different process) and cannot import
 * this function.
 */
export function classifyPluginErrorMessage(msg: string): ErrorCode {
  if (/overlaps with an existing/i.test(msg)) return "OVERLAP";
  if (/already exists/i.test(msg)) return "CONFLICT";
  if (/not found/i.test(msg)) return "NOT_FOUND";
  if (/invalid datetime/i.test(msg)) return "USAGE";
  return "RUNTIME";
}

type EvalEnvelope =
  | { ok: true; data: unknown }
  | { ok: false; error: string; code: ErrorCode };

export function parseEvalOutput(stdout: string): unknown {
  const lines = stdout.split("\n").map((l) => l.trimEnd()).filter(Boolean);
  const arrowLine = [...lines].reverse().find((l) => l.startsWith(ARROW_PREFIX));
  if (!arrowLine) {
    throw new CliError(
      `unexpected obsidian eval output: ${stdout.slice(0, 200)}`,
      "RUNTIME",
    );
  }
  const json = arrowLine.slice(ARROW_PREFIX.length);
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
    console.error(`[dry-run] obsidian vault=${opts.vault} eval code=<${code.length} chars>`);
    console.error("[dry-run] script body:");
    console.error(scriptBody);
    // TODO(phase-b): when --dry-run is wired through commander, callers
    // must short-circuit BEFORE invoking evalInObsidian so consumers
    // never receive this `undefined`. Re-evaluate return type if that
    // pattern doesn't hold.
    return undefined as T;
  }

  if (opts.verbose) {
    console.error(`[verbose] obsidian vault=${opts.vault} eval code=<${code.length} chars>`);
  }

  const t0 = performance.now();
  // Read stdout and stderr concurrently with awaiting `proc.exited`
  // to avoid pipe-buffer backpressure deadlock. Default Bun pipe
  // buffer is ~64KB on macOS; for larger payloads (Phase C reports)
  // consider switching to streamed reads.
  let proc;
  try {
    proc = Bun.spawn(
      ["obsidian", `vault=${opts.vault}`, "eval", `code=${code}`],
      { stdout: "pipe", stderr: "pipe" },
    );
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

  if (opts.verbose) {
    console.error(`[verbose] obsidian eval took ${Math.round(performance.now() - t0)}ms`);
  }

  if (exitCode !== 0) {
    throw new CliError(
      `obsidian CLI exited with code ${exitCode}: ${stderr.trim() || "(no stderr)"}`,
      "RUNTIME",
    );
  }

  if (stdout.trim() === "") {
    throw new CliError(
      `obsidian eval returned no output for vault="${opts.vault}" (plugin loaded?)`,
      "RUNTIME",
    );
  }
  return parseEvalOutput(stdout) as T;
}
