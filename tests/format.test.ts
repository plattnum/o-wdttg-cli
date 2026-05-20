import { describe, expect, it } from "bun:test";
import { render, renderError } from "../src/format.ts";
import { CliError } from "../src/errors.ts";

describe("render — json", () => {
  it("pretty-prints objects", () => {
    expect(render({ a: 1 }, { format: "json" })).toBe('{\n  "a": 1\n}');
  });

  it("pretty-prints arrays", () => {
    expect(render([1, 2], { format: "json" })).toBe("[\n  1,\n  2\n]");
  });
});

describe("render — table (array of objects)", () => {
  it("renders header + rows from first-row keys when no columns hint", () => {
    const out = render(
      [
        { a: "1", b: "two" },
        { a: "3", b: "four" },
      ],
      { format: "table" },
    );
    const lines = out.split("\n");
    expect(lines[0]).toBe("a  b   ");
    expect(lines[1]).toBe("-  ----");
    expect(lines[2]).toBe("1  two ");
    expect(lines[3]).toBe("3  four");
  });

  it("honors columns hint and fills missing keys with empty string", () => {
    const out = render(
      [
        { a: "1", b: "two" },
        { a: "3" }, // b missing
      ],
      { format: "table", columns: ["a", "b", "c"] },
    );
    const lines = out.split("\n");
    expect(lines[0]).toBe("a  b    c");
    expect(lines[2]).toBe("1  two   ");
    expect(lines[3]).toBe("3        ");
  });

  it("stringifies non-string cell values (numbers, booleans, null)", () => {
    const out = render(
      [{ n: 42, b: true, x: null, s: "hi" }],
      { format: "table" },
    );
    const lines = out.split("\n");
    expect(lines[0]).toBe("n   b     x     s ");
    expect(lines[2]).toBe("42  true  null  hi");
  });

  it("renders (no rows) for empty arrays", () => {
    expect(render([], { format: "table" })).toBe("(no rows)");
  });

  it("renders arrays of scalars as a single-column-ish table without crashing", () => {
    // Edge case: array of non-objects has no keys to derive columns from.
    // Should not crash; should produce a sensible (or at minimum non-empty,
    // non-throwing) output.
    expect(() => render([1, 2, 3], { format: "table" })).not.toThrow();
  });
});

describe("render — table (single object)", () => {
  it("flattens nested objects with dot-notation field paths", () => {
    const out = render(
      {
        vault: { name: "personal-vault", path: "/x/y" },
        plugin: { version: "1.0.1" },
      },
      { format: "table" },
    );
    const lines = out.split("\n");
    expect(lines[0]).toBe("field           value         ");
    expect(lines[1]).toBe("--------------  --------------");
    expect(lines[2]).toBe("vault.name      personal-vault");
    expect(lines[3]).toBe("vault.path      /x/y          ");
    expect(lines[4]).toBe("plugin.version  1.0.1         ");
  });

  it("renders (empty) for empty objects", () => {
    expect(render({}, { format: "table" })).toBe("(empty)");
  });

  it("renders scalars as their string form", () => {
    expect(render(42, { format: "table" })).toBe("42");
    expect(render("hello", { format: "table" })).toBe("hello");
  });

  it("renders null and undefined as empty string", () => {
    expect(render(null, { format: "table" })).toBe("");
    expect(render(undefined, { format: "table" })).toBe("");
  });

  it("treats Date as a leaf value (does not flatten into empty)", () => {
    const d = new Date("2026-05-19T12:00:00.000Z");
    const out = render({ when: d, label: "x" }, { format: "table" });
    // Date inside an object should appear as its ISO string, not vanish
    expect(out).toContain("when");
    expect(out).toContain("2026-05-19T12:00:00.000Z");
    expect(out).toContain("label");
    expect(out).toContain("x");
  });

  it("handles Symbol and function cell values without crashing", () => {
    const s = Symbol("token");
    const f = () => 1;
    // Smoke: rendering must not throw, and the resulting string must contain
    // some recognizable form of the value.
    const out = render({ s, f, plain: "ok" }, { format: "table" });
    expect(out).toContain("plain");
    expect(out).toContain("ok");
    // String(Symbol("token")) === "Symbol(token)"
    expect(out).toContain("Symbol(token)");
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
