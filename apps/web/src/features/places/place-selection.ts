import type { Itinerary, Place } from "@intellitravel/contracts";

const snapshotAttribution = "Datos del itinerario guardado.";
const maxTagsShown = 5;
export const maxExtractChars = 600;

/**
 * Lugar seleccionado a partir de su id: prefiere el `Place` completo de la
 * búsqueda; si solo existe en el itinerario, sintetiza uno mínimo con la
 * instantánea de la parada (dirección si se guardó; sin etiquetas ni enlaces).
 */
export function resolveSelectablePlace(
  placeId: string,
  places: readonly Place[],
  itinerary: Itinerary | null,
): Place | null {
  const full = places.find((place) => place.id === placeId);
  if (full) {
    return full;
  }

  for (const day of itinerary?.days ?? []) {
    for (const stop of day.stops) {
      if (stop.placeId !== placeId) {
        continue;
      }

      return {
        id: stop.placeId,
        provider: stop.place.provider,
        providerPlaceId: stop.place.providerPlaceId,
        name: stop.place.name,
        category: stop.place.category,
        tags: [],
        latitude: stop.place.latitude,
        longitude: stop.place.longitude,
        address: stop.place.address,
        website: null,
        wikipediaUrl: null,
        sourceUrl: stop.place.sourceUrl,
        attribution: snapshotAttribution,
        lastFetchedAt: itinerary?.updatedAt ?? new Date(0).toISOString(),
      };
    }
  }

  return null;
}

const categoryLabels: Record<Place["category"], string> = {
  museum: "Museo",
  restaurant: "Restaurante",
  nightlife: "Ocio nocturno",
  park: "Parque",
  temple: "Templo",
  viewpoint: "Mirador",
  other: "Otro",
};

export function categoryLabel(category: Place["category"]): string {
  return categoryLabels[category];
}

/** Etiquetas técnicas de OSM (`clave=valor`), limitadas para la tarjeta. */
export function visibleTags(tags: readonly string[]): string[] {
  return tags.slice(0, maxTagsShown);
}

/** Recorta el extracto para la tarjeta sin cortar palabras a la mitad. */
export function truncateExtract(
  text: string,
  maxLength: number = maxExtractChars,
): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) {
    return trimmed;
  }

  const cut = trimmed.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(" ");
  const base = lastSpace > maxLength * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${base.trimEnd()}…`;
}

/** Solo enlaces http(s): los datos externos no deben abrir otros esquemas. */
export function httpLink(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  try {
    const protocol = new URL(value).protocol;
    return protocol === "https:" || protocol === "http:" ? value : null;
  } catch {
    return null;
  }
}

export function askAboutPlaceText(name: string): string {
  return `Cuéntame sobre ${name}`;
}
