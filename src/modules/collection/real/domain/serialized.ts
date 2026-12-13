// Serialized card copy helpers (ADR 0011 option b, Task #68).

/** Maximum supported print run size for a serialized printing (matches DB check constraint). */
export const MAX_SERIAL_NUMBER = 999_999;

/** Whether `serialNumber` and `maxSerial` form a valid serialized range (1 <= serial <= max <= 999,999). */
export function isValidSerial(serialNumber: number, maxSerial: number): boolean {
  return (
    Number.isSafeInteger(serialNumber) &&
    Number.isSafeInteger(maxSerial) &&
    maxSerial >= 1 &&
    maxSerial <= MAX_SERIAL_NUMBER &&
    serialNumber >= 1 &&
    serialNumber <= maxSerial
  );
}

/** Formats a serialized copy number as `#127/500`. */
export function formatSerial(serialNumber: number, maxSerial: number): string {
  return `#${serialNumber}/${maxSerial}`;
}
