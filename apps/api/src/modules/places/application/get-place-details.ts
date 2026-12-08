import { Inject, Injectable } from "@nestjs/common";
import type {
  Place,
  PlaceDetails,
  PlaceEnrichment,
  PlaceImage,
} from "@travelmind/contracts";
import {
  containsInjection,
  sanitizeFactText,
} from "../../assistant/place-facts.js";
import {
  OFFICIAL_SITE_PROVIDER,
  PLACE_WEBSITE_PROVIDER,
  WIKIPEDIA_PROVIDER,
} from "../places.tokens.js";
import type { OfficialSiteProvider } from "../official-site-provider.js";
import type { PlaceWebsiteProvider } from "../place-website-provider.js";
import type {
  WikipediaExtract,
  WikipediaProvider,
} from "../wikipedia-provider.js";
import { GetPlace } from "./get-place.js";

export const wikipediaLabel = "Wikipedia";
const maxExtractLength = 2000;
const wikipediaImageAttribution =
  "Imagen: Wikipedia / Wikimedia Commons (CC BY-SA).";

export interface PlaceEnrichOptions {
  /** City/destination hint for Wikipedia search when `wikipediaUrl` is absent. */
  localityHint?: string | null;
}

@Injectable()
export class GetPlaceDetails {
  constructor(
    @Inject(GetPlace) private readonly getPlace: GetPlace,
    @Inject(WIKIPEDIA_PROVIDER) private readonly wikipedia: WikipediaProvider,
    @Inject(OFFICIAL_SITE_PROVIDER)
    private readonly officialSites: OfficialSiteProvider,
    @Inject(PLACE_WEBSITE_PROVIDER)
    private readonly placeWebsites: PlaceWebsiteProvider,
  ) {}

  async execute(
    placeId: string,
    options: PlaceEnrichOptions = {},
  ): Promise<PlaceDetails> {
    const place = this.getPlace.execute(placeId);
    const localityHint = options.localityHint ?? place.address ?? null;
    const [enrichment, officialSite, websitePage] = await Promise.all([
      this.enrich(place, { localityHint }),
      this.enrichOfficialSite(place),
      this.enrichWebsite(place),
    ]);
    return { ...place, enrichment, officialSite, websitePage };
  }

  /**
   * Optional Wikipedia enrichment: by URL when present, otherwise resolve by
   * name + locality. Never throws.
   */
  async enrich(
    place: Pick<Place, "name" | "address" | "wikipediaUrl">,
    options: PlaceEnrichOptions = {},
  ): Promise<PlaceEnrichment | null> {
    try {
      let found: Awaited<ReturnType<WikipediaProvider["fetchExtract"]>> = null;
      if (place.wikipediaUrl) {
        found = await this.wikipedia.fetchExtract(place.wikipediaUrl);
      } else {
        found = await this.wikipedia.resolveAndFetch({
          name: place.name,
          localityHint: options.localityHint ?? place.address,
        });
        if (found === null) {
          return null;
        }
      }

      if (!place.wikipediaUrl && found === null) {
        return null;
      }

      const extract =
        found === null ? "" : sanitizeFactText(found.extract, maxExtractLength);
      const sourceUrl = found?.canonicalUrl ?? place.wikipediaUrl ?? null;
      if (sourceUrl === null) {
        return null;
      }

      if (
        found === null ||
        extract.length === 0 ||
        containsInjection(extract)
      ) {
        return {
          extract: null,
          sourceUrl,
          sourceLabel: wikipediaLabel,
          fetchedAt: null,
          image: null,
        };
      }

      return {
        extract,
        sourceUrl: found.canonicalUrl,
        sourceLabel: wikipediaLabel,
        fetchedAt: new Date().toISOString(),
        image: placeImageFromWikipedia(found),
      };
    } catch {
      return null;
    }
  }

  /**
   * Allowlisted museum exhibition pages only. `null` when the place is not a
   * curated museum or the fetch fails. Never throws.
   */
  async enrichOfficialSite(
    place: Pick<Place, "name" | "category">,
  ): Promise<PlaceEnrichment | null> {
    if (place.category !== "museum") {
      return null;
    }

    try {
      const found = await this.officialSites.fetchMuseumPage(place.name);
      if (!found) {
        return null;
      }
      const extract = sanitizeFactText(found.extract, maxExtractLength);
      if (extract.length === 0 || containsInjection(extract)) {
        return {
          extract: null,
          sourceUrl: found.sourceUrl,
          sourceLabel: found.sourceLabel,
          fetchedAt: null,
          image: null,
        };
      }
      return {
        extract,
        sourceUrl: found.sourceUrl,
        sourceLabel: found.sourceLabel,
        fetchedAt: new Date().toISOString(),
        image: null,
      };
    } catch {
      return null;
    }
  }

  /**
   * Optional scrape of the place's own website host. Never throws.
   */
  async enrichWebsite(
    place: Pick<Place, "name" | "website">,
  ): Promise<PlaceEnrichment | null> {
    if (!place.website) {
      return null;
    }

    try {
      const found = await this.placeWebsites.fetchWebsitePage(
        place.website,
        place.name,
      );
      if (!found) {
        return null;
      }
      const extract = sanitizeFactText(found.extract, maxExtractLength);
      if (extract.length === 0 || containsInjection(extract)) {
        return {
          extract: null,
          sourceUrl: found.sourceUrl,
          sourceLabel: found.sourceLabel,
          fetchedAt: null,
          image: null,
        };
      }
      return {
        extract,
        sourceUrl: found.sourceUrl,
        sourceLabel: found.sourceLabel,
        fetchedAt: new Date().toISOString(),
        image: null,
      };
    } catch {
      return null;
    }
  }
}

function placeImageFromWikipedia(found: WikipediaExtract): PlaceImage | null {
  const thumb = found.thumbnail;
  if (thumb === null) {
    return null;
  }
  try {
    const url = new URL(thumb.url);
    if (url.protocol !== "https:" || url.hostname !== "upload.wikimedia.org") {
      return null;
    }
    return {
      url: url.toString(),
      attribution: wikipediaImageAttribution,
      width: thumb.width,
      height: thumb.height,
    };
  } catch {
    return null;
  }
}
