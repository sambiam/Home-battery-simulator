/**
 * Timezone-aware time helpers built on Luxon.
 *
 * All raw Home Assistant timestamps are UTC instants; all billing, day
 * grouping and time-of-day logic happens in the user's local timezone
 * (default Australia/Adelaide). Every function here takes the timezone
 * explicitly so nothing depends on the host machine's locale.
 */
import { DateTime } from 'luxon';

export const DEFAULT_TIMEZONE = 'Australia/Adelaide';

export const INTERVAL_MINUTES = 30;
export const INTERVAL_MS = INTERVAL_MINUTES * 60 * 1000;
export const INTERVAL_HOURS = INTERVAL_MINUTES / 60;

/** Parse an ISO UTC timestamp (as found in HA exports) to epoch ms. */
export function parseUtcIso(iso: string): number | null {
  const dt = DateTime.fromISO(iso, { zone: 'utc' });
  return dt.isValid ? dt.toMillis() : null;
}

/** Floor an epoch to the start of its 30-minute interval. */
export function floorToInterval(epochMs: number): number {
  return Math.floor(epochMs / INTERVAL_MS) * INTERVAL_MS;
}

/** Local ISO timestamp (with offset) for an instant. */
export function toLocalIso(epochMs: number, timezone: string): string {
  return DateTime.fromMillis(epochMs, { zone: timezone }).toISO({
    suppressMilliseconds: true,
  })!;
}

/** Local calendar date (YYYY-MM-DD) for an instant. */
export function toLocalDate(epochMs: number, timezone: string): string {
  return DateTime.fromMillis(epochMs, { zone: timezone }).toISODate()!;
}

/** Local YYYY-MM month key for an instant. */
export function toLocalMonth(epochMs: number, timezone: string): string {
  return DateTime.fromMillis(epochMs, { zone: timezone }).toFormat('yyyy-MM');
}

/** Local "HH:mm" for an instant. */
export function toLocalTimeOfDay(epochMs: number, timezone: string): string {
  return DateTime.fromMillis(epochMs, { zone: timezone }).toFormat('HH:mm');
}

/** Local ISO weekday, 1 = Monday .. 7 = Sunday. */
export function toLocalWeekday(epochMs: number, timezone: string): number {
  return DateTime.fromMillis(epochMs, { zone: timezone }).weekday;
}

/** Local month number 1-12. */
export function toLocalMonthNumber(epochMs: number, timezone: string): number {
  return DateTime.fromMillis(epochMs, { zone: timezone }).month;
}

export function isWeekend(epochMs: number, timezone: string): boolean {
  return toLocalWeekday(epochMs, timezone) >= 6;
}

/**
 * Index of the 30-minute interval within its local day (0-47 normally;
 * DST transition days may have 46 or 50 slots — computed from wall-clock
 * minutes so ranks and time brackets stay aligned with local time).
 */
export function localIntervalIndex(epochMs: number, timezone: string): number {
  const dt = DateTime.fromMillis(epochMs, { zone: timezone });
  return Math.floor((dt.hour * 60 + dt.minute) / INTERVAL_MINUTES);
}

/**
 * Parse "HH:mm" to minutes since midnight. Returns null when malformed.
 * "24:00" is accepted as the end-of-day boundary (1440) — the natural way
 * to write "until midnight" for a bracket's endTime.
 */
export function parseTimeOfDay(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  if (hours === 24 && minutes === 0) return 1440;
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** Display date as DD/MM/YY, in the given timezone if the input is an epoch ms. */
export function formatDisplayDate(value: number | Date | string, timezone?: string): string {
  const dt =
    typeof value === 'number'
      ? DateTime.fromMillis(value, timezone ? { zone: timezone } : undefined)
      : typeof value === 'string'
        ? DateTime.fromISO(value, timezone ? { zone: timezone } : undefined)
        : DateTime.fromJSDate(value, timezone ? { zone: timezone } : undefined);
  return dt.toFormat('dd/MM/yy');
}

/** Display date and time as "DD/MM/YY, HH:mm", in the given timezone if provided. */
export function formatDisplayDateTime(value: number | Date | string, timezone?: string): string {
  const dt =
    typeof value === 'number'
      ? DateTime.fromMillis(value, timezone ? { zone: timezone } : undefined)
      : typeof value === 'string'
        ? DateTime.fromISO(value, timezone ? { zone: timezone } : undefined)
        : DateTime.fromJSDate(value, timezone ? { zone: timezone } : undefined);
  return dt.toFormat('dd/MM/yy, HH:mm');
}

/** Display a "YYYY-MM" month key as "MM/YY". */
export function formatDisplayMonth(monthKey: string): string {
  const dt = DateTime.fromFormat(monthKey, 'yyyy-MM');
  return dt.isValid ? dt.toFormat('MM/yy') : monthKey;
}

/** Minutes since local midnight for an instant. */
export function minutesSinceMidnight(epochMs: number, timezone: string): number {
  const dt = DateTime.fromMillis(epochMs, { zone: timezone });
  return dt.hour * 60 + dt.minute;
}

/**
 * Whether a local time falls inside [start, end). Supports windows that wrap
 * past midnight (e.g. 22:00-07:00). A zero-length window (equal start/end,
 * e.g. "00:00"-"00:00") is the natural way to write "all day" and is treated
 * as covering the full 24 hours, not as matching nothing.
 */
export function isTimeInWindow(minutes: number, startMinutes: number, endMinutes: number): boolean {
  if (startMinutes === endMinutes) return true;
  if (startMinutes < endMinutes) return minutes >= startMinutes && minutes < endMinutes;
  return minutes >= startMinutes || minutes < endMinutes;
}

/**
 * Hours from an instant until the next occurrence of a local wall-clock time
 * (e.g. "08:00"). If the instant is exactly at the target it returns 24.
 * DST-safe: measures real elapsed hours, not wall-clock difference.
 */
export function hoursUntilLocalTime(epochMs: number, timezone: string, hhmm: string): number {
  const targetMinutes = parseTimeOfDay(hhmm) ?? 480;
  const now = DateTime.fromMillis(epochMs, { zone: timezone });
  let target = now.startOf('day').plus({ minutes: targetMinutes });
  while (target.toMillis() <= epochMs) {
    target = target.plus({ days: 1 }).startOf('day').plus({ minutes: targetMinutes });
  }
  return (target.toMillis() - epochMs) / 3_600_000;
}
