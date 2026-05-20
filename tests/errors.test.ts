import { describe, expect, it } from "bun:test";
import { CliError, exitCodeFor, type ErrorCode } from "../src/errors.ts";

describe("CliError", () => {
  it("captures message and code", () => {
    const err = new CliError("boom", "OVERLAP");
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe("boom");
    expect(err.code).toBe("OVERLAP");
    expect(err.name).toBe("CliError");
  });

  it("supports optional details", () => {
    const err = new CliError("nope", "NOT_FOUND", { id: "acme" });
    expect(err.details).toEqual({ id: "acme" });
  });
});

describe("exitCodeFor", () => {
  it("maps known codes", () => {
    const cases: Array<[ErrorCode, number]> = [
      ["RUNTIME", 1],
      ["USAGE", 2],
      ["OVERLAP", 3],
      ["CONFLICT", 3],
      ["NOT_FOUND", 4],
    ];
    for (const [code, expected] of cases) {
      expect(exitCodeFor(code)).toBe(expected);
    }
  });

  it("falls back to 1 for unknown codes", () => {
    expect(exitCodeFor("__never__" as ErrorCode)).toBe(1);
  });
});
