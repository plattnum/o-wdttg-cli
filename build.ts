import { mkdir } from "node:fs/promises";

await mkdir("dist", { recursive: true });

// Target may be passed as the first arg (e.g. `bun run build.ts bun-linux-x64`).
// When omitted, build for the current host — Bun's --compile cross-builds, but
// codesign only works when the host is macOS, so the default keeps local dev
// builds runnable without extra setup.
function hostTarget(): string {
  const os =
    process.platform === "darwin"
      ? "darwin"
      : process.platform === "win32"
        ? "windows"
        : "linux";
  const arch = process.arch === "arm64" ? "arm64" : "x64";
  return `bun-${os}-${arch}`;
}

const target = process.argv[2] ?? hostTarget();

if (!/^bun-(darwin|linux|windows)-(x64|arm64)$/.test(target)) {
  console.error(`Unsupported target: ${target}`);
  console.error(
    "Expected one of: bun-darwin-arm64, bun-darwin-x64, bun-linux-x64, bun-linux-arm64, bun-windows-x64",
  );
  process.exit(2);
}

const suffix = target.replace(/^bun-/, "");
const isWindows = target.startsWith("bun-windows-");
const outfile = `dist/owdttg-${suffix}${isWindows ? ".exe" : ""}`;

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
//
// Guarded on host platform because `codesign` only exists on macOS — CI
// jobs that cross-compile darwin binaries from Linux skip signing and
// rely on the user (or a later notarization step) to sign.
if (target.startsWith("bun-darwin-") && process.platform === "darwin") {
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
