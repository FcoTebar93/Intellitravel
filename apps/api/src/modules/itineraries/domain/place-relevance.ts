import type { Place, PlaceCategory } from "@travelmind/contracts";
import { containsInjection } from "../../assistant/place-facts.js";
import { recognitionScore } from "./rank-places.js";

/**
 * Relevance helpers for agent place search (U3): drop POI noise, exclude
 * itinerary stops, and rank by the traveler's question theme.
 */

export interface PlaceLike {
  id: string;
  name: string;
  category: PlaceCategory;
  tags?: readonly string[];
  wikipediaUrl?: string | null;
  website?: string | null;
}

/** Fold for name comparisons (accents / case). */
export function normalizePlaceName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("en")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Non-sightseeing POIs that Google/OSM often return for a category query
 * (coworking labeled as temple, rental spaces, prayer rooms, etc.).
 */
const noiseNamePattern =
  /\b(?:rental|rent\b|cowork|co-work|prayer\s*room|oratorio|parking|estacionamiento|car\s*park|atm\b|コンビニ|convenience\s*store|gas\s*station|gasolinera|laundry|lavander|hair\s*salon|barber|clinic|clinica|hospital|pharmacy|farmacia|bank\b|banco\b|post\s*office|correos|police|policia|embassy|embajada|apartment|apartamento|hostel|guesthouse|capsule\s*hotel|business\s*center|meeting\s*room|office\s*space|rental\s*space|share\s*house|manga\s*cafe|net\s*cafe|internet\s*cafe|karaoke\s*box|pachinko|love\s*hotel)\b/i;

const noiseTagPattern =
  /^(?:amenity=(?:atm|bank|clinic|hospital|pharmacy|parking|fuel|car_rental|bicycle_rental)|shop=(?:convenience|laundry)|office=|tourism=apartment)/i;

/** Famous, high-traffic names — useful for ranking, costly for «menos turístico». */
const megaTouristPattern =
  /\b(?:national\s+museum|museo\s+nacional|kiyomizu|nishiki|fushimi\s+inari|arashiyama|kinkaku|ginkaku|golden\s+pavilion|silver\s+pavilion|todaiji|senso-?ji|meiji\s+jingu|tokyo\s+tower|skytree)\b/i;

const nonTempleReligion =
  /church|iglesia|教会|christian|クリスチャン|islamic|mezquita|chabad|synagogue|sinagoga|mosque|mustard\s*seed|salvation\s*army|baptist|methodist|catholic\s+church/i;

export function isNoisePlace(place: PlaceLike): boolean {
  if (noiseNamePattern.test(place.name)) {
    return true;
  }
  for (const tag of place.tags ?? []) {
    if (noiseTagPattern.test(tag)) {
      return true;
    }
  }
  return false;
}

export function isMegaTouristName(name: string): boolean {
  return megaTouristPattern.test(name);
}

export function itineraryPlaceExclusions(
  stops: ReadonlyArray<{ placeId: string; name: string }>,
): { ids: Set<string>; names: Set<string> } {
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const stop of stops) {
    ids.add(stop.placeId);
    names.add(normalizePlaceName(stop.name));
  }
  return { ids, names };
}

function wantsTemple(question: string): boolean {
  return (
    /\b(?:templo|santuario|temple|shrine)\b/i.test(question) &&
    !/\bmuseo\b/i.test(question)
  );
}

function thematicBoost(place: PlaceLike, question: string): number {
  const q = normalizePlaceName(question);
  const hay = normalizePlaceName(
    `${place.name} ${(place.tags ?? []).join(" ")} ${place.category}`,
  );
  let boost = 0;

  if (/samur|sengoku|castillo|castle|nijo|bushido|epoca\s+de\s+guerras/.test(q)) {
    if (/castillo|castle|nijo|samur|sengoku|bushido/.test(hay)) {
      boost += 8;
    } else if (place.category === "temple" || place.category === "museum") {
      boost += 2;
    }
  }
  if (/gastronom|platos?|comida|market|mercado|ramen|kaiseki|nishiki/.test(q)) {
    if (
      place.category === "restaurant" ||
      /market|mercado|nishiki|ramen|izakaya/.test(hay)
    ) {
      boost += 6;
    }
  }
  if (/museo|museum|coleccion|exposicion/.test(q)) {
    if (place.category === "museum") {
      boost += 5;
    }
  }
  if (/histor|patrimonio|unesco|epoca|periodo/.test(q)) {
    if (
      place.category === "temple" ||
      place.category === "museum" ||
      /castle|castillo|palace|palacio|unesco|heritage/.test(hay)
    ) {
      boost += 3;
    }
  }
  if (wantsTemple(question)) {
    if (
      /templo|santuario|dera|\bji\b|jinja|shrine|寺|神社/.test(hay) &&
      !nonTempleReligion.test(place.name)
    ) {
      boost += 6;
    }
  }
  if (
    /menos\s+turistic|offbeat|poco\s+conocido|menos\s+conocido|tranquilo/.test(q)
  ) {
    if (isMegaTouristName(place.name)) {
      boost -= 10;
    } else {
      boost += 4;
      if (place.category === "temple" && !/national|nacional/.test(hay)) {
        boost += 2;
      }
    }
  }

  return boost;
}

/**
 * Filters noise and itinerary/anchor duplicates, then ranks for the question.
 * Returns a new array; does not mutate input.
 */
export function filterAndRankSearchPlaces(
  places: readonly Place[],
  options: {
    question: string;
    excludeIds?: ReadonlySet<string>;
    excludeNames?: ReadonlySet<string>;
    anchorPlaceId?: string | null;
  },
): Place[] {
  const excludeIds = options.excludeIds ?? new Set<string>();
  const excludeNames = options.excludeNames ?? new Set<string>();
  const templeAsk = wantsTemple(options.question);

  const filtered = places.filter((place) => {
    if (containsInjection(place.name)) {
      return false;
    }
    if (isNoisePlace(place)) {
      return false;
    }
    if (excludeIds.has(place.id)) {
      return false;
    }
    if (excludeNames.has(normalizePlaceName(place.name))) {
      return false;
    }
    if (
      options.anchorPlaceId !== null &&
      options.anchorPlaceId !== undefined &&
      place.id === options.anchorPlaceId
    ) {
      return false;
    }
    if (templeAsk && nonTempleReligion.test(place.name)) {
      return false;
    }
    return true;
  });

  return [...filtered].sort((left, right) => {
    const leftScore =
      thematicBoost(left, options.question) + recognitionScore(left);
    const rightScore =
      thematicBoost(right, options.question) + recognitionScore(right);
    if (rightScore !== leftScore) {
      return rightScore - leftScore;
    }
    return left.name.localeCompare(right.name, "en");
  });
}
