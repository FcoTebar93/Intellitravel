import type { PlaceCategory } from "@intellitravel/contracts";

export type OsmTagFilter = {
  key: string;
  value: string;
};

const categoryFilters: Record<PlaceCategory, OsmTagFilter[]> = {
  museum: [{ key: "tourism", value: "museum" }],
  restaurant: [{ key: "amenity", value: "restaurant" }],
  nightlife: [
    { key: "amenity", value: "bar" },
    { key: "amenity", value: "pub" },
    { key: "amenity", value: "nightclub" },
  ],
  park: [{ key: "leisure", value: "park" }],
  temple: [{ key: "amenity", value: "place_of_worship" }],
  viewpoint: [{ key: "tourism", value: "viewpoint" }],
  other: [],
};

export function filtersForCategories(
  categories: PlaceCategory[],
): OsmTagFilter[] {
  const filters: OsmTagFilter[] = [];
  const seen = new Set<string>();
  for (const category of categories) {
    for (const filter of categoryFilters[category]) {
      const key = `${filter.key}=${filter.value}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      filters.push(filter);
    }
  }
  return filters;
}

export function categoryFromTags(
  tags: Record<string, string>,
): PlaceCategory | null {
  if (tags.tourism === "museum") {
    return "museum";
  }
  if (tags.amenity === "restaurant") {
    return "restaurant";
  }
  if (
    tags.amenity === "bar" ||
    tags.amenity === "pub" ||
    tags.amenity === "nightclub"
  ) {
    return "nightlife";
  }
  if (tags.leisure === "park") {
    return "park";
  }
  if (tags.amenity === "place_of_worship") {
    return "temple";
  }
  if (tags.tourism === "viewpoint") {
    return "viewpoint";
  }
  return null;
}
