/**
 * Bundled sample dataset (a real household's history, address and other
 * identifying details scrubbed) so the app is usable immediately without an
 * upload. Served as a static asset and parsed through the exact same
 * Home Assistant CSV pipeline as a user upload.
 */
/** Fixed batch id for the default dataset in the entity pool (never regenerated, unlike upload batch ids). */
export const DEFAULT_BATCH_ID = 'default';
export const DEFAULT_DATASET_FILE_NAME = 'default-energy-history.csv';
export const DEFAULT_DATASET_URL = `${import.meta.env.BASE_URL}default-data/energy-history.csv`;
export const DEFAULT_DATASET_DATE_RANGE_TEXT = 'November 2025 – July 2026';
export const DEFAULT_DATASET_NAME = `Default sample data (${DEFAULT_DATASET_DATE_RANGE_TEXT})`;
