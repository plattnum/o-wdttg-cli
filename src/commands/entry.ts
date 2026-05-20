import { Command } from "commander";
import { CliError } from "../errors.ts";
import { evalInObsidian, resolveVault } from "../eval.ts";
import { renderJson } from "../output.ts";
import type { TimeEntry } from "../types.ts";

interface ListOpts {
  vault?: string;
  month?: string;
  from?: string;
  to?: string;
  today?: boolean;
  client?: string;
  project?: string;
  activity?: string;
  verbose?: boolean;
}

interface GetOpts {
  vault?: string;
  start: string;
  end: string;
  verbose?: boolean;
}

const MONTH_RE = /^\d{4}-\d{2}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

function validateListOpts(opts: ListOpts): void {
  const selectors = [opts.month, opts.from || opts.to, opts.today].filter(Boolean);
  if (selectors.length > 1) {
    throw new CliError(
      "pass only one of --month, --from/--to, --today",
      "USAGE",
    );
  }
  if (opts.month && !MONTH_RE.test(opts.month)) {
    throw new CliError(`--month must be YYYY-MM (got "${opts.month}")`, "USAGE");
  }
  if (opts.from && !DATE_RE.test(opts.from)) {
    throw new CliError(`--from must be YYYY-MM-DD (got "${opts.from}")`, "USAGE");
  }
  if (opts.to && !DATE_RE.test(opts.to)) {
    throw new CliError(`--to must be YYYY-MM-DD (got "${opts.to}")`, "USAGE");
  }
  if ((opts.from && !opts.to) || (opts.to && !opts.from)) {
    throw new CliError("pass both --from and --to together", "USAGE");
  }
}

function buildListScript(opts: ListOpts): string {
  // Filters that always apply inside the payload. An empty filter value
  // means "no filter" — the in-eval check short-circuits.
  const client = JSON.stringify(opts.client ?? "");
  const project = JSON.stringify(opts.project ?? "");
  const activity = JSON.stringify(opts.activity ?? "");
  const filters = `
    .filter(e => { const v = ${client};   return v === "" || e.client   === v; })
    .filter(e => { const v = ${project};  return v === "" || e.project  === v; })
    .filter(e => { const v = ${activity}; return v === "" || e.activity === v; })
  `;

  if (opts.month) {
    return `
      const parsed = await dm.loadMonth(${JSON.stringify(opts.month)});
      return parsed.entries${filters};
    `;
  }
  if (opts.from && opts.to) {
    return `
      const start = new Date(${JSON.stringify(opts.from)} + "T00:00:00");
      const end   = new Date(${JSON.stringify(opts.to)} + "T23:59:59");
      const entries = await dm.loadDateRange(start, end);
      return entries${filters};
    `;
  }
  // default: today
  return `
    const entries = await dm.loadTodayEntries();
    return entries${filters};
  `;
}

export function registerEntryCommand(program: Command): void {
  const entry = program.command("entry").description("Time entry operations");

  entry
    .command("list")
    .description("List time entries")
    .option("--vault <name>", "vault name (overrides WDTTG_VAULT)")
    .option("--month <YYYY-MM>", "list a whole month")
    .option("--from <YYYY-MM-DD>", "range start (requires --to)")
    .option("--to <YYYY-MM-DD>", "range end (requires --from)")
    .option("--today", "today only (default if no other selector)")
    .option("--client <id>", "filter by client id")
    .option("--project <id>", "filter by project id")
    .option("--activity <id>", "filter by activity id")
    .option("--verbose", "log eval timings to stderr")
    .action(async (opts: ListOpts) => {
      validateListOpts(opts);
      const vault = resolveVault(opts.vault);
      const script = buildListScript(opts);
      const entries = await evalInObsidian<TimeEntry[]>(script, {
        vault,
        verbose: opts.verbose,
      });
      process.stdout.write(renderJson(entries) + "\n");
    });

  entry
    .command("get")
    .description("Get a single entry by (start, end) identity")
    .requiredOption("--start <YYYY-MM-DD HH:mm>", "entry start datetime")
    .requiredOption("--end <YYYY-MM-DD HH:mm>", "entry end datetime")
    .option("--vault <name>", "vault name (overrides WDTTG_VAULT)")
    .option("--verbose", "log eval timings to stderr")
    .action(async (opts: GetOpts) => {
      if (!DATETIME_RE.test(opts.start)) {
        throw new CliError(`--start must be "YYYY-MM-DD HH:mm" (got "${opts.start}")`, "USAGE");
      }
      if (!DATETIME_RE.test(opts.end)) {
        throw new CliError(`--end must be "YYYY-MM-DD HH:mm" (got "${opts.end}")`, "USAGE");
      }
      const vault = resolveVault(opts.vault);
      // Identity is the (startDateTime, endDateTime) timestamp pair because
      // the plugin returns `start`/`end` as HH:mm only; comparing strings
      // would not survive cross-midnight (+1) entries. We turn the user's
      // full "YYYY-MM-DD HH:mm" strings into Dates inside the eval and
      // compare by getTime().
      const script = `
        const startStr = ${JSON.stringify(opts.start)};
        const endStr   = ${JSON.stringify(opts.end)};
        const targetStart = new Date(startStr.replace(" ", "T"));
        const targetEnd   = new Date(endStr.replace(" ", "T"));
        const date  = startStr.substring(0, 10);
        const onDate = await dm.loadEntriesForDate(new Date(date + "T00:00:00"));
        const found = onDate.find(e =>
          e.startDateTime && e.endDateTime &&
          new Date(e.startDateTime).getTime() === targetStart.getTime() &&
          new Date(e.endDateTime).getTime()   === targetEnd.getTime()
        );
        if (!found) throw new Error("Entry not found: " + startStr + " to " + endStr);
        return found;
      `;
      const entry = await evalInObsidian<TimeEntry>(script, {
        vault,
        verbose: opts.verbose,
      });
      process.stdout.write(renderJson(entry) + "\n");
    });
}
