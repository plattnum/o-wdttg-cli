import { Command } from "commander";
import { CliError } from "../errors.ts";
import { evalInObsidian, resolveVault } from "../eval.ts";
import { render } from "../format.ts";
import type { GlobalOpts, TimeEntry } from "../types.ts";
import { MONTH_RE, DATE_RE, DATETIME_RE, assertDateTime } from "../validators.ts";

interface ListOpts extends GlobalOpts {
  month?: string;
  from?: string;
  to?: string;
  today?: boolean;
  client?: string;
  project?: string;
  activity?: string;
}

interface GetOpts extends GlobalOpts {
  start: string;
  end: string;
}

interface AddOpts extends GlobalOpts {
  start: string;
  end: string;
  client: string;
  project?: string;
  activity?: string;
  description?: string;
  linkedNote?: string;
}

interface UpdateOpts extends GlobalOpts {
  start: string;
  end: string;
  newStart?: string;
  newEnd?: string;
  client?: string;
  project?: string;
  activity?: string;
  description?: string;
  linkedNote?: string;
}

interface DeleteOpts extends GlobalOpts {
  start: string;
  end: string;
}

interface NowOpts extends GlobalOpts {
  client: string;
  project?: string;
  activity?: string;
  description?: string;
  linkedNote?: string;
}

const ENTRY_COLUMNS = [
  "date",
  "start",
  "end",
  "durationMinutes",
  "client",
  "project",
  "activity",
  "description",
];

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
    .option("--month <YYYY-MM>", "list a whole month")
    .option("--from <YYYY-MM-DD>", "range start (requires --to)")
    .option("--to <YYYY-MM-DD>", "range end (requires --from)")
    .option("--today", "today only (default if no other selector)")
    .option("--client <id>", "filter by client id")
    .option("--project <id>", "filter by project id")
    .option("--activity <id>", "filter by activity id")
    .action(async (_localOpts, cmd) => {
      const opts = cmd.optsWithGlobals() as ListOpts;
      validateListOpts(opts);
      const vault = resolveVault(opts.vault);
      const script = buildListScript(opts);
      const entries = await evalInObsidian<TimeEntry[]>(script, {
        vault,
        verbose: opts.verbose,
      });
      process.stdout.write(render(entries, { format: opts.output ?? "json", columns: ENTRY_COLUMNS }) + "\n");
    });

  entry
    .command("get")
    .description("Get a single entry by (start, end) identity")
    .requiredOption("--start <YYYY-MM-DD HH:mm>", "entry start datetime")
    .requiredOption("--end <YYYY-MM-DD HH:mm>", "entry end datetime")
    .action(async (_localOpts, cmd) => {
      const opts = cmd.optsWithGlobals() as GetOpts;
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
      const format = opts.output ?? "json";
      const payload = format === "table" ? [entry] : entry;
      process.stdout.write(render(payload, { format, columns: ENTRY_COLUMNS }) + "\n");
    });

  entry
    .command("add")
    .description("Add a new time entry")
    .requiredOption("--start <YYYY-MM-DD HH:mm>", "entry start datetime")
    .requiredOption("--end <YYYY-MM-DD HH:mm>", "entry end datetime")
    .requiredOption("--client <id>", "client id (required by the plugin)")
    .option("--project <id>", "project id")
    .option("--activity <id>", "activity id")
    .option("--description <text>", "free text description", "")
    .option("--linked-note <wikilink>", "optional [[wikilink]] to a related note", "")
    .action(async (_localOpts, cmd) => {
      const opts = cmd.optsWithGlobals() as AddOpts;
      assertDateTime(opts.start, "--start");
      assertDateTime(opts.end, "--end");
      const vault = resolveVault(opts.vault);
      const date = opts.start.substring(0, 10);
      const script = `
        return await dm.createEntry({
          date: ${JSON.stringify(date)},
          start: ${JSON.stringify(opts.start)},
          end: ${JSON.stringify(opts.end)},
          client: ${JSON.stringify(opts.client)},
          project: ${JSON.stringify(opts.project ?? "")},
          activity: ${JSON.stringify(opts.activity ?? "")},
          description: ${JSON.stringify(opts.description ?? "")},
          linkedNote: ${JSON.stringify(opts.linkedNote ?? "")}
        });
      `;
      const created = await evalInObsidian<TimeEntry>(script, {
        vault,
        verbose: opts.verbose,
      });
      const format = opts.output ?? "json";
      const payload = format === "table" ? [created] : created;
      process.stdout.write(render(payload, { format, columns: ENTRY_COLUMNS }) + "\n");
    });

  entry
    .command("update")
    .description("Update an existing entry, identified by (--start, --end)")
    .requiredOption("--start <YYYY-MM-DD HH:mm>", "identity: entry start datetime")
    .requiredOption("--end <YYYY-MM-DD HH:mm>", "identity: entry end datetime")
    .option("--new-start <YYYY-MM-DD HH:mm>", "new start datetime")
    .option("--new-end <YYYY-MM-DD HH:mm>", "new end datetime")
    .option("--client <id>", "new client id")
    .option("--project <id>", "new project id")
    .option("--activity <id>", "new activity id")
    .option("--description <text>", "new description")
    .option("--linked-note <wikilink>", "new linked-note wikilink")
    .action(async (_localOpts, cmd) => {
      const opts = cmd.optsWithGlobals() as UpdateOpts;
      assertDateTime(opts.start, "--start");
      assertDateTime(opts.end, "--end");
      if (opts.newStart !== undefined) assertDateTime(opts.newStart, "--new-start");
      if (opts.newEnd !== undefined) assertDateTime(opts.newEnd, "--new-end");

      const partial: Record<string, string> = {};
      if (opts.newStart !== undefined) partial.start = opts.newStart;
      if (opts.newEnd !== undefined) partial.end = opts.newEnd;
      if (opts.client !== undefined) partial.client = opts.client;
      if (opts.project !== undefined) partial.project = opts.project;
      if (opts.activity !== undefined) partial.activity = opts.activity;
      if (opts.description !== undefined) partial.description = opts.description;
      if (opts.linkedNote !== undefined) partial.linkedNote = opts.linkedNote;

      if (Object.keys(partial).length === 0) {
        throw new CliError(
          "pass at least one of --new-start, --new-end, --client, --project, --activity, --description, --linked-note",
          "USAGE",
        );
      }

      const vault = resolveVault(opts.vault);
      const script = `
        const startStr = ${JSON.stringify(opts.start)};
        const endStr   = ${JSON.stringify(opts.end)};
        const targetStart = new Date(startStr.replace(" ", "T"));
        const targetEnd   = new Date(endStr.replace(" ", "T"));
        const date  = startStr.substring(0, 10);
        const onDate = await dm.loadEntriesForDate(new Date(date + "T00:00:00"));
        const old = onDate.find(e =>
          e.startDateTime && e.endDateTime &&
          new Date(e.startDateTime).getTime() === targetStart.getTime() &&
          new Date(e.endDateTime).getTime()   === targetEnd.getTime()
        );
        if (!old) throw new Error("Entry not found: " + startStr + " to " + endStr);
        const partial = ${JSON.stringify(partial)};
        // The plugin's updateEntry merges old + partial and then calls
        // parseDateTime on the merged start/end. The plugin stores start/end
        // as HH:mm on read (spec §4.3), so if we pass only one side we must
        // reconstruct the other as a full "YYYY-MM-DD HH:mm" from the
        // Date timestamps (NOT old.date + old.{start|end} — that breaks for
        // cross-midnight entries where end is on the next day).
        const fmt = (d) => {
          const x = new Date(d);
          const Y = x.getFullYear();
          const M = String(x.getMonth() + 1).padStart(2, "0");
          const D = String(x.getDate()).padStart(2, "0");
          const h = String(x.getHours()).padStart(2, "0");
          const m = String(x.getMinutes()).padStart(2, "0");
          return Y + "-" + M + "-" + D + " " + h + ":" + m;
        };
        if (partial.start !== undefined && partial.end === undefined) {
          partial.end = fmt(old.endDateTime);
        } else if (partial.end !== undefined && partial.start === undefined) {
          partial.start = fmt(old.startDateTime);
        }
        // Reject inverted intervals before writing — the plugin's updateEntry
        // does not validate this and silently produces negative durationMinutes.
        if (partial.start !== undefined || partial.end !== undefined) {
          const effStart = new Date((partial.start ?? fmt(old.startDateTime)).replace(" ", "T"));
          const effEnd   = new Date((partial.end   ?? fmt(old.endDateTime)).replace(" ", "T"));
          if (effEnd.getTime() <= effStart.getTime()) {
            throw new Error("Invalid datetime: end must be after start");
          }
        }
        return await dm.updateEntry(old, partial);
      `;
      const updated = await evalInObsidian<TimeEntry>(script, {
        vault,
        verbose: opts.verbose,
      });
      const format = opts.output ?? "json";
      const payload = format === "table" ? [updated] : updated;
      process.stdout.write(render(payload, { format, columns: ENTRY_COLUMNS }) + "\n");
    });

  entry
    .command("delete")
    .description("Delete an entry, identified by (--start, --end)")
    .requiredOption("--start <YYYY-MM-DD HH:mm>", "identity: entry start datetime")
    .requiredOption("--end <YYYY-MM-DD HH:mm>", "identity: entry end datetime")
    .action(async (_localOpts, cmd) => {
      const opts = cmd.optsWithGlobals() as DeleteOpts;
      assertDateTime(opts.start, "--start");
      assertDateTime(opts.end, "--end");
      const vault = resolveVault(opts.vault);
      const script = `
        const startStr = ${JSON.stringify(opts.start)};
        const endStr   = ${JSON.stringify(opts.end)};
        const targetStart = new Date(startStr.replace(" ", "T"));
        const targetEnd   = new Date(endStr.replace(" ", "T"));
        const date  = startStr.substring(0, 10);
        const onDate = await dm.loadEntriesForDate(new Date(date + "T00:00:00"));
        const old = onDate.find(e =>
          e.startDateTime && e.endDateTime &&
          new Date(e.startDateTime).getTime() === targetStart.getTime() &&
          new Date(e.endDateTime).getTime()   === targetEnd.getTime()
        );
        if (!old) throw new Error("Entry not found: " + startStr + " to " + endStr);
        await dm.deleteEntry(old);
        return { deleted: { start: startStr, end: endStr } };
      `;
      const result = await evalInObsidian<{ deleted: { start: string; end: string } }>(script, {
        vault,
        verbose: opts.verbose,
      });
      process.stdout.write(render(result, { format: opts.output ?? "json" }) + "\n");
    });

  entry
    .command("now")
    .description("Add an entry from the end of the latest entry today to now (rounded to 5min)")
    .requiredOption("--client <id>", "client id (required)")
    .option("--project <id>", "project id")
    .option("--activity <id>", "activity id")
    .option("--description <text>", "description", "")
    .option("--linked-note <wikilink>", "linked-note wikilink", "")
    .action(async (_localOpts, cmd) => {
      const opts = cmd.optsWithGlobals() as NowOpts;
      const vault = resolveVault(opts.vault);
      const script = `
        const now = new Date();
        now.setSeconds(0, 0);
        now.setMinutes(now.getMinutes() - (now.getMinutes() % 5));
        const yyyy = now.getFullYear();
        const mm = String(now.getMonth()+1).padStart(2,'0');
        const dd = String(now.getDate()).padStart(2,'0');
        const today = yyyy + "-" + mm + "-" + dd;
        const entries = await dm.loadEntriesForDate(new Date(today + "T00:00:00"));
        const sorted = entries.slice().sort((a, b) =>
          new Date(a.endDateTime).getTime() - new Date(b.endDateTime).getTime()
        );
        const last = sorted[sorted.length - 1];
        if (!last) {
          throw new Error("Entry not found: no prior entry today to roll from. Pass --start explicitly via 'entry add'.");
        }
        const startDate = new Date(last.endDateTime);
        if (startDate.getTime() >= now.getTime()) {
          throw new Error("nothing to track: the most recent entry ends at or after now");
        }
        const fmt = (d) =>
          d.getFullYear() + "-" +
          String(d.getMonth()+1).padStart(2,'0') + "-" +
          String(d.getDate()).padStart(2,'0') + " " +
          String(d.getHours()).padStart(2,'0') + ":" +
          String(d.getMinutes()).padStart(2,'0');
        return await dm.createEntry({
          date: today,
          start: fmt(startDate),
          end: fmt(now),
          client: ${JSON.stringify(opts.client)},
          project: ${JSON.stringify(opts.project ?? "")},
          activity: ${JSON.stringify(opts.activity ?? "")},
          description: ${JSON.stringify(opts.description ?? "")},
          linkedNote: ${JSON.stringify(opts.linkedNote ?? "")}
        });
      `;
      const created = await evalInObsidian<TimeEntry>(script, {
        vault,
        verbose: opts.verbose,
      });
      const format = opts.output ?? "json";
      const payload = format === "table" ? [created] : created;
      process.stdout.write(render(payload, { format, columns: ENTRY_COLUMNS }) + "\n");
    });
}
