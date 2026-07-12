/**
 * Validated categorical chart palette (see styles.css / dataviz method).
 * Hues are assigned by fixed slot order per entity, never cycled or ranked.
 */
export const SERIES_COLORS = [
  '#2a78d6',
  '#1baf7a',
  '#eda100',
  '#008300',
  '#4a3aa7',
  '#e34948',
  '#e87ba4',
  '#eb6834',
] as const;

export const CHART_GRID = '#e1e0d9';
export const CHART_AXIS = '#c3c2b7';
export const CHART_MUTED = '#898781';

export function seriesColor(index: number): string {
  return SERIES_COLORS[index % SERIES_COLORS.length]!;
}

/** Fixed colour per inverter operating mode — used by the timeline's mode strip. */
export const MODE_COLORS: Record<string, string> = {
  importing: seriesColor(0),
  exporting: seriesColor(1),
  general: '#a8a69c',
  offGrid: seriesColor(2),
  recorded: seriesColor(4),
};

export const MODE_LABELS: Record<string, string> = {
  importing: 'Importing',
  exporting: 'Exporting',
  general: 'General',
  offGrid: 'Off-grid',
  recorded: 'Recorded (baseline)',
};
