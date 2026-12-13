import { describe, expect, it } from "vitest";
import { formatSerial, isValidSerial, MAX_SERIAL_NUMBER } from "./serialized";

describe("serialized card helpers (Task #68)", () => {
  it("accepts whole numbers from 1 up to maxSerial (max 999,999)", () => {
    expect(isValidSerial(1, 1)).toBe(true);
    expect(isValidSerial(127, 500)).toBe(true);
    expect(isValidSerial(500, 500)).toBe(true);
    expect(isValidSerial(1, MAX_SERIAL_NUMBER)).toBe(true);
    expect(isValidSerial(MAX_SERIAL_NUMBER, MAX_SERIAL_NUMBER)).toBe(true);
  });

  it("rejects out-of-range, inverted, and non-integer values", () => {
    expect(isValidSerial(0, 500)).toBe(false);
    expect(isValidSerial(-1, 500)).toBe(false);
    expect(isValidSerial(501, 500)).toBe(false);
    expect(isValidSerial(1, 0)).toBe(false);
    expect(isValidSerial(1, MAX_SERIAL_NUMBER + 1)).toBe(false);
    expect(isValidSerial(1.5, 500)).toBe(false);
    expect(isValidSerial(1, 500.5)).toBe(false);
    expect(isValidSerial(Number.NaN, 500)).toBe(false);
  });

  it("formats serial numbers as #serial/max", () => {
    expect(formatSerial(127, 500)).toBe("#127/500");
    expect(formatSerial(1, 1)).toBe("#1/1");
  });
});
