import { describe, expect, it } from "bun:test";
import { CliError } from "../src/errors.ts";
import { buildEvalCode, parseEvalOutput } from "../src/eval.ts";

describe("buildEvalCode", () => {
  it("wraps the script body in an async IIFE that returns a JSON envelope", () => {
    const code = buildEvalCode("return 42");
    expect(code).toContain('app.plugins.plugins["where-did-the-time-go"]');
    expect(code).toContain("return 42");
    expect(code).toContain('ok: true');
    expect(code).toContain('ok: false');
  });

  it("classifies overlap, conflict, not-found, and invalid-datetime errors", () => {
    const code = buildEvalCode("");
    expect(code).toContain('overlaps with an existing');
    expect(code).toContain('already exists');
    expect(code).toContain('not found');
    expect(code).toContain('invalid datetime');
  });
});

describe("parseEvalOutput", () => {
  it("returns data on ok=true", () => {
    const stdout = 'noise about installer\n=> {"ok":true,"data":{"x":1}}\n';
    expect(parseEvalOutput(stdout)).toEqual({ x: 1 });
  });

  it("throws CliError with the classified code on ok=false", () => {
    const stdout = '=> {"ok":false,"error":"Entry overlaps...","code":"OVERLAP"}';
    expect(() => parseEvalOutput(stdout)).toThrow(CliError);
    try {
      parseEvalOutput(stdout);
    } catch (e) {
      expect(e).toBeInstanceOf(CliError);
      expect((e as CliError).code).toBe("OVERLAP");
      expect((e as CliError).message).toBe("Entry overlaps...");
    }
  });

  it("throws RUNTIME when no => line is found", () => {
    expect(() => parseEvalOutput("some junk\nno arrow here")).toThrow(
      /unexpected obsidian eval output/i,
    );
  });

  it("throws RUNTIME when the result is not valid JSON", () => {
    expect(() => parseEvalOutput("=> not json")).toThrow(/parse/i);
  });
});
