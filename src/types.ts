// Manually mirrored from src/types.ts in the plugin. Update when the plugin
// shape changes; there is no compile-time link between the two.
//
// IMPORTANT: in memory the plugin stores `start` and `end` as "HH:mm" only
// (formatted off `startDateTime`). On INPUT to `createEntry`/`updateEntry`
// the plugin expects full "YYYY-MM-DD HH:mm" strings — same field name,
// different content. Phase A is read-only so we only see the HH:mm form;
// Phase B handles the write-side asymmetry.

export interface TimeEntry {
  date: string;            // YYYY-MM-DD
  start: string;           // "HH:mm" on read; "YYYY-MM-DD HH:mm" on write
  end: string;             // same as start
  description: string;
  project?: string;
  activity?: string;
  client: string;
  linkedNote?: string;
  startDateTime?: string;  // ISO string after JSON.stringify of the Date
  endDateTime?: string;
  lineNumber?: number;
  durationMinutes?: number;
}

export interface Client {
  id: string;
  name: string;
  color: string;
  archived: boolean;
  rate: number;
  currency: string;
  address?: string;
  email?: string;
  taxId?: string;
  paymentTerms?: string;
  notes?: string;
}

export interface Project {
  id: string;
  name: string;
  color: string;
  archived: boolean;
  clientId: string;
  rateOverride?: number;
}

export interface Activity {
  id: string;
  name: string;
  color: string;
  clientId: string;
}

/**
 * Options declared at program level in main.ts and inherited by every
 * subcommand via cmd.optsWithGlobals(). Reserved names — subcommands MUST
 * NOT redeclare these.
 */
export interface GlobalOpts {
  vault?: string;
  verbose?: boolean;
  output?: OutputFormat;
}

/**
 * Supported `--output` formats. JSON is the default and is the machine-readable
 * canonical shape. Table is for terminal humans.
 */
export type OutputFormat = "json" | "table";
