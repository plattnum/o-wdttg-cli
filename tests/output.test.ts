import { describe, expect, it } from "bun:test";
import { CliError } from "../src/errors.ts";
import { renderJson, renderError } from "../src/output.ts";

describe("renderJson", () => {
  it("serializes plain objects with 2-space indent", () => {
    expect(renderJson({ a: 1 })).toBe('{\n  "a": 1\n}');
  });

  it("serializes arrays", () => {
    expect(renderJson([1, 2, 3])).toBe("[\n  1,\n  2,\n  3\n]");
  });
});

describe("renderError", () => {
  it("produces a single-line JSON envelope from a CliError", () => {
    const err = new CliError("bad thing", "OVERLAP", { with: "old" });
    const out = renderError(err);
    expect(out).not.toContain("\n");
    expect(JSON.parse(out)).toEqual({
      error: "bad thing",
      code: "OVERLAP",
      details: { with: "old" },
    });
  });

  it("classifies plain Error as RUNTIME with no details", () => {
    const out = renderError(new Error("kaboom"));
    expect(JSON.parse(out)).toEqual({ error: "kaboom", code: "RUNTIME" });
  });

  it("omits details when CliError has none", () => {
    const out = renderError(new CliError("nope", "USAGE"));
    expect(JSON.parse(out)).toEqual({ error: "nope", code: "USAGE" });
    expect(out).not.toContain("details");
  });

  it("coerces non-Error thrown values to RUNTIME", () => {
    expect(JSON.parse(renderError("boom"))).toEqual({ error: "boom", code: "RUNTIME" });
    expect(JSON.parse(renderError(undefined))).toEqual({ error: "undefined", code: "RUNTIME" });
  });
});
