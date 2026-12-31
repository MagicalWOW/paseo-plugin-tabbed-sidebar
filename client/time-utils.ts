export type RelativeTimeUnit = "now" | "minutes" | "hours" | "days" | "months" | "years";

export interface RelativeTimeParts {
  unit: RelativeTimeUnit;
  count: number;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const UNITS: readonly (readonly [number, Exclude<RelativeTimeUnit, "now">])[] = [
  [365 * DAY_MS, "years"],
  [30 * DAY_MS, "months"],
  [DAY_MS, "days"],
  [HOUR_MS, "hours"],
  [MINUTE_MS, "minutes"],
];

export function getRelativeTimeParts(
  isoTimestamp: string | null | undefined,
  nowMs: number,
): RelativeTimeParts | null {
  if (!isoTimestamp || !Number.isFinite(nowMs)) return null;
  const parsedMs = Date.parse(isoTimestamp);
  if (!Number.isFinite(parsedMs)) return null;

  const diffMs = Math.max(0, nowMs - parsedMs);
  for (const [unitMs, unit] of UNITS) {
    if (diffMs >= unitMs) {
      const count = Math.floor(diffMs / unitMs);
      return { unit, count: unit === "months" ? Math.min(11, count) : count };
    }
  }
  return { unit: "now", count: 0 };
}
