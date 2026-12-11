import type { Place, PlaceCategory } from "@intellitravel/contracts";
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
  /\b(?:rental|rent\b|cowork|co-work|prayer\s*room|oratorio|parking|estacionamiento|car\s*park|atm\b|コンビニ|convenience\s*store|gas\s*station|gasolinera|laundry|lavander|hair\s*salon|barber|clinic|clinica|hospital|pharmacy|farmacia|bank\b|banco\b|post\s*office|correos|police|policia|embassy|embajada|apartment|apartamento|hostel|guesthouse|capsule\s*hotel|business\s*center|meeting\s*room|office\s*space|rental\s*space|share\s*house|manga\s*cafe|net\s*cafe|internet\s*cafe|karaoke\s*box|pachinko|love\s*hotel|shumucho|チャーチ|corps\b|mustard\s*seed|baptist|methodist)\b/i;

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

function wantsSamuraiTheme(question: string): boolean {
  return /samur|sengoku|castillo|castle|nijo|bushido|epoca\s+de\s+guerras/.test(
    normalizePlaceName(question),
  );
}

function wantsOffbeat(question: string): boolean {
  return /menos\s+turistic|offbeat|poco\s+conocido|menos\s+conocido|tranquilo/.test(
    normalizePlaceName(question),
  );
}

/**
 * Indoor/outdoor heuristic by category only (Q16). Temples/parks/viewpoints
 * are treated as mostly outdoor; museums/restaurants/nightlife as indoor.
 */
export function isLikelyIndoorCategory(category: PlaceCategory): boolean {
  return (
    category === "museum" ||
    category === "restaurant" ||
    category === "nightlife"
  );
}

function thematicBoost(place: PlaceLike, question: string): number {
  const q = normalizePlaceName(question);
  const hay = normalizePlaceName(
    `${place.name} ${(place.tags ?? []).join(" ")} ${place.category}`,
  );
  let boost = 0;

  if (wantsSamuraiTheme(question)) {
    if (/castillo|castle|nijo|samur|sengoku|bushido|palace|palacio/.test(hay)) {
      boost += 10;
    } else if (
      place.category === "temple" &&
      /dera|\bji\b|jinja|寺|神社|sanjusangen|kodai/.test(hay)
    ) {
      boost += 5;
    } else if (
      place.category === "museum" &&
      /samur|armor|castillo|history|historia|sword/.test(hay)
    ) {
      boost += 4;
    } else if (place.category === "museum") {
      // Generic art museums are a weak Sengoku substitute (Q6/Q17 live probe).
      boost -= 2;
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
  if (
    /museo|museum|coleccion|exposicion/.test(q) &&
    !wantsSamuraiTheme(question)
  ) {
    if (place.category === "museum") {
      boost += 5;
    }
  }
  if (/histor|patrimonio|unesco|epoca|periodo/.test(q)) {
    if (
      place.category === "temple" ||
      /castle|castillo|palace|palacio|unesco|heritage/.test(hay)
    ) {
      boost += 3;
    } else if (place.category === "museum" && !wantsSamuraiTheme(question)) {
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
  if (wantsOffbeat(question)) {
    if (isMegaTouristName(place.name)) {
      boost -= 14;
    } else {
      boost += 6;
      if (place.category === "temple" && !/national|nacional/.test(hay)) {
        boost += 3;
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

  const offbeat = wantsOffbeat(options.question);
  const samurai = wantsSamuraiTheme(options.question);

  return [...filtered].sort((left, right) => {
    // recognitionScore rewards landmarks/Wikipedia — useful by default, but it
    // fights «menos turístico» and can drown samurai-themed castles (Q9/Q6).
    const recognitionWeight = offbeat ? 0.15 : samurai ? 0.35 : 1;
    const leftScore =
      thematicBoost(left, options.question) +
      recognitionScore(left) * recognitionWeight;
    const rightScore =
      thematicBoost(right, options.question) +
      recognitionScore(right) * recognitionWeight;
    if (rightScore !== leftScore) {
      return rightScore - leftScore;
    }
    return left.name.localeCompare(right.name, "en");
  });
}
