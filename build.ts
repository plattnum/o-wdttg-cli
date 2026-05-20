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

// On macOS, Bun's --compile output is unsigned. Hardened systems (arm64
// in particular) kill unsigned Mach-O binaries on exec. Ad-hoc sign so
// the binary is runnable immediately. Identity "-" means "ad-hoc".
//
// Bun's compile output ships with a placeholder LC_CODE_SIGNATURE load
// command but no valid signature blob, which makes `codesign --sign`
// fail with "invalid or unsupported format for signature". Strip the
// placeholder first via --remove-signature (idempotent, exits 0 even
// on truly-unsigned binaries) then ad-hoc sign.
if (target.startsWith("bun-darwin-")) {
  const strip = Bun.spawn(
    ["codesign", "--remove-signature", outfile],
    { stdout: "inherit", stderr: "inherit" },
  );
  const stripExit = await strip.exited;
  if (stripExit !== 0) {
    console.error(`codesign --remove-signature failed with exit ${stripExit}.`);
    process.exit(stripExit);
  }

  const sign = Bun.spawn(
    ["codesign", "--sign", "-", "--force", outfile],
    { stdout: "inherit", stderr: "inherit" },
  );
  const signExit = await sign.exited;
  if (signExit !== 0) {
    console.error(`codesign failed with exit ${signExit}; the binary may not run on hardened macOS systems.`);
    process.exit(signExit);
  }
}

console.error(`Built ${outfile}`);
