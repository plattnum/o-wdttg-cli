import { mkdir } from "node:fs/promises";

await mkdir("dist", { recursive: true });

// Phase A: single target. Phase D adds the other three.
const target = "bun-darwin-arm64";
const outfile = "dist/wdttg-obsidian-darwin-arm64";

console.error(`Building ${target} -> ${outfile}`);

// `bun build --compile` is only available via the CLI (not Bun.build()),
// so we shell out. If a future Bun version adds --compile to the JS API,
// swap this for a Bun.build({ compile: true }) call.
const proc = Bun.spawn(
  ["bun", "build", "src/main.ts", "--compile", `--target=${target}`, "--outfile", outfile],
  { stdout: "inherit", stderr: "inherit" },
);
const exit = await proc.exited;
if (exit !== 0) process.exit(exit);

console.error(`Built ${outfile}`);
