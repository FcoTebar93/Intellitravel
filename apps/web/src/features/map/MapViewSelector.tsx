import type { MapStyleOption, MapViewId } from "@intellitravel/contracts";

const STORAGE_KEY = "intellitravel.mapViewId";

export function readStoredMapViewId(
  styles: MapStyleOption[],
): MapViewId | null {
  if (styles.length === 0) {
    return null;
  }
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && styles.some((style) => style.id === stored)) {
      return stored as MapViewId;
    }
  } catch {
    // private mode / blocked storage
  }
  return styles[0]?.id ?? null;
}

export function storeMapViewId(id: MapViewId): void {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // ignore
  }
}

export function MapViewSelector({
  styles,
  selectedId,
  onSelect,
}: {
  styles: MapStyleOption[];
  selectedId: MapViewId;
  onSelect: (id: MapViewId) => void;
}) {
  if (styles.length < 2) {
    return null;
  }

  return (
    <div
      className="flex flex-wrap gap-1 rounded-2xl bg-white/95 p-1 shadow-lg"
      role="group"
      aria-label="Vista del mapa"
    >
      {styles.map((style) => {
        const active = style.id === selectedId;
        return (
          <button
            key={style.id}
            type="button"
            aria-pressed={active}
            className={
              active
                ? "rounded-xl bg-stone-900 px-3 py-1.5 text-xs font-medium text-white"
                : "rounded-xl px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
            }
            onClick={() => {
              onSelect(style.id);
            }}
          >
            {style.label}
          </button>
        );
      })}
    </div>
  );
}
