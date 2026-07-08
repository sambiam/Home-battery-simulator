/** Generic tab strip, used for main navigation and strategy browser-tabs. */
export interface TabItem {
  id: string;
  label: string;
  badge?: string;
}

interface TabsProps {
  tabs: TabItem[];
  activeId: string | null;
  onSelect(id: string): void;
  onAdd?(): void;
  addLabel?: string;
}

export default function Tabs({ tabs, activeId, onSelect, onAdd, addLabel }: TabsProps) {
  return (
    <div className="flex flex-wrap items-end gap-1 border-b border-stone-300">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onSelect(tab.id)}
          className={`rounded-t-md border border-b-0 px-4 py-2 text-sm font-medium transition-colors ${
            tab.id === activeId
              ? 'border-stone-300 bg-white text-stone-900'
              : 'border-transparent bg-stone-200/60 text-stone-500 hover:bg-stone-200 hover:text-stone-700'
          }`}
        >
          {tab.label}
          {tab.badge && (
            <span className="ml-2 rounded bg-stone-200 px-1.5 py-0.5 text-xs text-stone-500">{tab.badge}</span>
          )}
        </button>
      ))}
      {onAdd && (
        <button
          onClick={onAdd}
          className="mb-1 ml-1 rounded px-3 py-1 text-sm text-stone-500 hover:bg-stone-200 hover:text-stone-800"
        >
          + {addLabel ?? 'Add'}
        </button>
      )}
    </div>
  );
}
