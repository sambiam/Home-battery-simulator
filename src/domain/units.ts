/** Small numeric/unit helpers shared across the domain layer. */

import { INTERVAL_HOURS } from './time';

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Round to a fixed number of decimals to keep persisted numbers tidy. */
export function round(value: number, decimals = 6): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

/** Convert an average power over one interval into energy. */
export function kwToKwhPerInterval(kw: number): number {
  return kw * INTERVAL_HOURS;
}

/** Convert an interval's energy back into average power. */
export function kwhPerIntervalToKw(kwh: number): number {
  return kwh / INTERVAL_HOURS;
}

/**
 * Parse a Home Assistant state string to a number. `unknown`, `unavailable`,
 * `none`, empty strings and non-numeric text all become null.
 */
export function parseStateNumber(state: string | null | undefined): number | null {
  if (state === null || state === undefined) return null;
  const trimmed = state.trim();
  if (trimmed === '') return null;
  const lower = trimmed.toLowerCase();
  if (lower === 'unknown' || lower === 'unavailable' || lower === 'none' || lower === 'null' || lower === 'nan') {
    return null;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

export function formatMoney(value: number): string {
  const sign = value < 0 ? '-' : '';
  return `${sign}$${Math.abs(value).toFixed(2)}`;
}

export function formatKwh(value: number): string {
  return `${value.toFixed(2)} kWh`;
}

let idCounter = 0;

/** Generate a unique id (crypto.randomUUID when available, fallback for tests). */
export function newId(prefix = ''): string {
  const raw =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${(idCounter++).toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return prefix ? `${prefix}_${raw}` : raw;
}
