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
