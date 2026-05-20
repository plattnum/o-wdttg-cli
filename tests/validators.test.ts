import { describe, expect, it } from "bun:test";
import { CliError } from "../src/errors.ts";
import {
  MONTH_RE,
  DATE_RE,
  DATETIME_RE,
  assertMonth,
  assertDate,
  assertDateTime,
} from "../src/validators.ts";

describe("regex constants", () => {
  it("MONTH_RE matches YYYY-MM only", () => {
    expect(MONTH_RE.test("2026-01")).toBe(true);
    expect(MONTH_RE.test("2026-1")).toBe(false);
    expect(MONTH_RE.test("2026-01-15")).toBe(false);
    expect(MONTH_RE.test("bogus")).toBe(false);
  });

  it("DATE_RE matches YYYY-MM-DD only", () => {
    expect(DATE_RE.test("2026-01-15")).toBe(true);
    expect(DATE_RE.test("2026-01-15 06:15")).toBe(false);
    expect(DATE_RE.test("2026-1-15")).toBe(false);
  });

  it("DATETIME_RE matches \"YYYY-MM-DD HH:mm\" only", () => {
    expect(DATETIME_RE.test("2026-01-15 06:15")).toBe(true);
    expect(DATETIME_RE.test("2026-01-15T06:15")).toBe(false);
    expect(DATETIME_RE.test("2026-01-15 6:15")).toBe(false);
    expect(DATETIME_RE.test("2026-01-15")).toBe(false);
  });
});

describe("assertMonth", () => {
  it("returns silently for valid YYYY-MM", () => {
    expect(() => assertMonth("2026-01", "--month")).not.toThrow();
  });

  it("throws USAGE CliError on bad format with the flag name", () => {
    try {
      assertMonth("bogus", "--month");
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(CliError);
      expect((err as CliError).code).toBe("USAGE");
      expect((err as CliError).message).toContain("--month");
      expect((err as CliError).message).toContain("bogus");
    }
  });
});

describe("assertDate", () => {
  it("returns silently for valid YYYY-MM-DD", () => {
    expect(() => assertDate("2026-01-15", "--from")).not.toThrow();
  });

  it("throws USAGE CliError on bad format", () => {
    expect(() => assertDate("2026/01/15", "--from")).toThrow(CliError);
  });
});

describe("assertDateTime", () => {
  it("returns silently for valid \"YYYY-MM-DD HH:mm\"", () => {
    expect(() => assertDateTime("2026-01-15 06:15", "--start")).not.toThrow();
  });

  it("throws USAGE CliError on bad format", () => {
    try {
      assertDateTime("2026-01-15", "--start");
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(CliError);
      expect((err as CliError).code).toBe("USAGE");
      expect((err as CliError).message).toContain("--start");
    }
  });
});
