import { describe, expect, it } from "bun:test";
import { CliError } from "../src/errors.ts";
import { buildEvalCode, classifyPluginErrorMessage, parseEvalOutput } from "../src/eval.ts";

describe("buildEvalCode", () => {
  it("wraps the script body in an async IIFE that returns a JSON envelope", () => {
    const code = buildEvalCode("return 42");
    expect(code).toContain('app.plugins.plugins["where-did-the-time-go"]');
    expect(code).toContain("return 42");
    expect(code).toContain('ok: true');
    expect(code).toContain('ok: false');
  });
});

describe("classifyPluginErrorMessage", () => {
  it("returns OVERLAP for overlap messages", () => {
    expect(classifyPluginErrorMessage("Entry overlaps with an existing time entry")).toBe("OVERLAP");
  });

  it("returns CONFLICT for already-exists messages", () => {
    expect(classifyPluginErrorMessage("Client id 'acme' already exists")).toBe("CONFLICT");
  });

  it("returns NOT_FOUND for missing-record messages", () => {
    expect(classifyPluginErrorMessage("Client 'acme' not found")).toBe("NOT_FOUND");
  });

  it("returns USAGE for bad-datetime messages", () => {
    expect(classifyPluginErrorMessage('Invalid datetime format. Expected "YYYY-MM-DD HH:mm"')).toBe("USAGE");
  });

  it("falls back to RUNTIME for unrecognized messages", () => {
    expect(classifyPluginErrorMessage("kaboom")).toBe("RUNTIME");
  });

  it("matches case-insensitively", () => {
    expect(classifyPluginErrorMessage("OVERLAPS WITH AN EXISTING entry")).toBe("OVERLAP");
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
