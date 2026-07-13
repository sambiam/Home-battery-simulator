/** Searchable IANA timezone picker, opened from the header's "Change" button. */
import { useMemo, useState } from 'react';
import Modal from './Modal';

const FALLBACK_TIMEZONES = [
  'Australia/Adelaide',
  'Australia/Sydney',
  'Australia/Melbourne',
  'Australia/Brisbane',
  'Australia/Perth',
  'Australia/Darwin',
  'Australia/Hobart',
  'UTC',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'Europe/Madrid',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Asia/Tokyo',
  'Asia/Singapore',
  'Asia/Kolkata',
  'Asia/Dubai',
  'Pacific/Auckland',
];

function listTimezones(): string[] {
  try {
    const supportedValuesOf = (Intl as unknown as { supportedValuesOf?(key: string): string[] })
      .supportedValuesOf;
    if (supportedValuesOf) return supportedValuesOf('timeZone');
  } catch {
    // Fall through to the fallback list below.
  }
  return FALLBACK_TIMEZONES;
}

interface TimezonePickerProps {
  current: string;
  onClose(): void;
  onSelect(tz: string): void;
}

export default function TimezonePicker({ current, onClose, onSelect }: TimezonePickerProps) {
  const [query, setQuery] = useState('');
  const all = useMemo(listTimezones, []);
  const filtered = useMemo(
    () => all.filter((tz) => tz.toLowerCase().includes(query.toLowerCase())).slice(0, 200),
    [all, query],
  );

  return (
    <Modal title="Change timezone" onClose={onClose} widthClassName="max-w-md">
      <p className="mb-3 text-xs text-stone-500">
        Sets the working timezone used for day boundaries, time-of-day rules and newly built datasets.
        Selecting a saved dataset elsewhere still switches to the timezone it was built with.
      </p>
      <input
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search timezones…"
        className="mb-3 w-full rounded border border-stone-300 px-3 py-1.5 text-sm"
      />
      <ul className="max-h-72 overflow-y-auto text-sm">
        {filtered.map((tz) => (
          <li key={tz}>
            <button
              onClick={() => {
                onSelect(tz);
                onClose();
              }}
              className={`block w-full rounded px-2 py-1.5 text-left hover:bg-stone-100 ${
                tz === current ? 'bg-blue-50 font-medium text-blue-700' : ''
              }`}
            >
              {tz}
            </button>
          </li>
        ))}
        {filtered.length === 0 && <li className="px-2 py-1.5 text-stone-400">No matches.</li>}
      </ul>
    </Modal>
  );
}
