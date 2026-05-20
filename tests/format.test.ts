import { describe, expect, it } from "bun:test";
import { render } from "../src/format.ts";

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
});
