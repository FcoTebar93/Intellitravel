import { categoriesFromInterests } from "@travelmind/contracts";
import type { Place, PlaceCategory } from "@travelmind/contracts";
import { haversineMeters, type GeoPoint } from "./geo.js";

export interface RankingCriteria {
  interests: readonly string[];
  /** Categories in priority order; earlier entries rank higher. */
  categories: readonly PlaceCategory[];
  /** Free text terms matched against names and tags only. */
  extraTerms?: readonly string[];
  center: GeoPoint | null;
}

export interface RankedPlace {
  place: Place;
  score: number;
  matchedInterest: string | null;
}

const maxCategoryScore = 10;
const termScore = 3;
const maxTermScore = 9;
const maxDistancePenalty = 2.5;

export function rankPlacesByInterests(
  places: readonly Place[],
  criteria: RankingCriteria,
): RankedPlace[] {
  const interestTerms = criteria.interests.map((interest) => ({
    interest,
    categories: categoriesFromInterests([interest]),
    terms: tokenize(interest),
  }));
  const extraTerms = (criteria.extraTerms ?? []).flatMap(tokenize);

  const ranked = places.map((place): RankedPlace => {
    const haystack = normalize(`${place.name} ${place.tags.join(" ")}`);
    const categoryIndex = criteria.categories.indexOf(place.category);
    let score =
      categoryIndex >= 0 ? Math.max(1, maxCategoryScore - categoryIndex) : 0;

    const matchedTerms = new Set<string>();
    for (const term of [
      ...interestTerms.flatMap((entry) => entry.terms),
      ...extraTerms,
    ]) {
      if (haystack.includes(term)) {
        matchedTerms.add(term);
      }
    }
    score += Math.min(maxTermScore, matchedTerms.size * termScore);

    if (criteria.center) {
      const kilometers = haversineMeters(criteria.center, place) / 1000;
      score -= Math.min(maxDistancePenalty, kilometers * 0.5);
    }

    const matched = interestTerms.find(
      (entry) =>
        entry.categories.includes(place.category) ||
        entry.terms.some((term) => haystack.includes(term)),
    );

    return {
      place,
      score: Math.round(score * 1000) / 1000,
      matchedInterest: matched?.interest ?? null,
    };
  });

  return ranked.sort(
    (left, right) =>
      right.score - left.score ||
      left.place.name.localeCompare(right.place.name, "en") ||
      left.place.id.localeCompare(right.place.id, "en"),
  );
}

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("en");
}

/** Lower-cased word stems of length >= 4, so "Buddhism" matches "buddhist". */
function tokenize(text: string): string[] {
  const stems = normalize(text)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 4)
    .map((word) => (word.length > 5 ? word.slice(0, 5) : word));
  return [...new Set(stems)];
}
