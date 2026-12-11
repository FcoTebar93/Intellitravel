import type { Place } from "@intellitravel/contracts";
import { osmSourceUrl, stablePlaceId } from "./place-id.js";

const attribution = "Datos © OpenStreetMap contributors, ODbL. Fixture mock.";
const fetchedAt = "2026-01-01T00:00:00.000Z";

function fixture(
  providerPlaceId: string,
  input: Omit<
    Place,
    | "id"
    | "provider"
    | "providerPlaceId"
    | "sourceUrl"
    | "attribution"
    | "lastFetchedAt"
  >,
): Place {
  return {
    id: stablePlaceId("mock", providerPlaceId),
    provider: "mock",
    providerPlaceId,
    sourceUrl: osmSourceUrl(providerPlaceId),
    attribution,
    lastFetchedAt: fetchedAt,
    ...input,
  };
}

export const mockPlaces: Place[] = [
  fixture("node:1001", {
    name: "Kyoto National Museum",
    category: "museum",
    tags: ["tourism=museum"],
    latitude: 34.9902,
    longitude: 135.7727,
    address: "Kyoto, Japan",
    website: null,
    wikipediaUrl: null,
  }),
  fixture("node:1002", {
    name: "Kiyomizu-dera",
    category: "temple",
    tags: ["amenity=place_of_worship", "religion=buddhist"],
    latitude: 34.9949,
    longitude: 135.785,
    address: "Kyoto, Japan",
    website: "https://www.kiyomizudera.or.jp/",
    wikipediaUrl: "https://es.wikipedia.org/wiki/Kiyomizu-dera",
  }),
  fixture("node:1003", {
    name: "Nishiki Market Restaurant",
    category: "restaurant",
    tags: ["amenity=restaurant"],
    latitude: 35.005,
    longitude: 135.769,
    address: "Kyoto, Japan",
    website: null,
    wikipediaUrl: null,
  }),
  fixture("node:2001", {
    name: "Museo de Bellas Artes de Valencia",
    category: "museum",
    tags: ["tourism=museum"],
    latitude: 39.4792,
    longitude: -0.3695,
    address: "Valencia, España",
    website: null,
    wikipediaUrl:
      "https://es.wikipedia.org/wiki/Museo_de_Bellas_Artes_de_Valencia",
  }),
  fixture("node:2002", {
    name: "Central Bar Valencia",
    category: "nightlife",
    tags: ["amenity=bar"],
    latitude: 39.4738,
    longitude: -0.379,
    address: "Valencia, España",
    website: null,
    wikipediaUrl: null,
  }),
  fixture("node:2003", {
    name: "La Pepica",
    category: "restaurant",
    tags: ["amenity=restaurant"],
    latitude: 39.4605,
    longitude: -0.3235,
    address: "Valencia, España",
    website: null,
    wikipediaUrl: null,
  }),
];
