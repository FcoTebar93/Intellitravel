import { Inject, Injectable } from "@nestjs/common";
import type {
  Place,
  PlaceDetails,
  PlaceEnrichment,
  PlaceImage,
  PlaceOpeningHours,
} from "@intellitravel/contracts";
import {
  containsInjection,
  sanitizeFactText,
} from "../../assistant/place-facts.js";
import {
  OFFICIAL_SITE_PROVIDER,
  OPENING_HOURS_PROVIDER,
  PLACE_WEBSITE_PROVIDER,
  WIKIDATA_PROVIDER,
  WIKIPEDIA_PROVIDER,
} from "../places.tokens.js";
import type { OfficialSiteProvider } from "../official-site-provider.js";
import type { OpeningHoursProvider } from "../opening-hours-provider.js";
import type { PlaceWebsiteProvider } from "../place-website-provider.js";
import type { WikidataProvider } from "../wikidata-provider.js";
import { composeWikipediaExtractForQuestion } from "../../assistant/question-aspects.js";
import type {
  WikipediaExtract,
  WikipediaProvider,
} from "../wikipedia-provider.js";
import { wikipediaTitleMatchesPlace } from "../wikipedia-provider.js";
import { GetPlace } from "./get-place.js";

export const wikipediaLabel = "Wikipedia";
export const wikidataLabel = "Wikidata";
const maxExtractLength = 2000;
const wikipediaImageAttribution =
  "Imagen: Wikipedia / Wikimedia Commons (CC BY-SA).";

export interface PlaceEnrichOptions {
  /** City/destination hint for Wikipedia search when `wikipediaUrl` is absent. */
  localityHint?: string | null;
  /** Traveler question: used to pull matching Wikipedia sections (multipart asks). */
  question?: string | null;
  /** Wikipedia page URL when already resolved in this turn. */
  wikipediaUrl?: string | null;
}

@Injectable()
export class GetPlaceDetails {
  constructor(
    @Inject(GetPlace) private readonly getPlace: GetPlace,
    @Inject(WIKIPEDIA_PROVIDER) private readonly wikipedia: WikipediaProvider,
    @Inject(WIKIDATA_PROVIDER) private readonly wikidata: WikidataProvider,
    @Inject(OPENING_HOURS_PROVIDER)
    private readonly openingHoursProvider: OpeningHoursProvider,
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
    const enrichment = await this.enrich(place, {
      localityHint,
      question: options.question,
    });
    const [officialSite, websitePage, wikidata, openingHours] =
      await Promise.all([
        this.enrichOfficialSite(place),
        this.enrichWebsite(place),
        this.enrichWikidata(place, {
          localityHint,
          wikipediaUrl: enrichment?.sourceUrl ?? place.wikipediaUrl,
        }),
        this.enrichOpeningHours(place),
      ]);
    return {
      ...place,
      enrichment,
      officialSite,
      websitePage,
      wikidata,
      openingHours,
    };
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
        // Drop cross-city / generic false positives even if the provider
        // returned an extract (resolve already filters; belt-and-suspenders).
        if (
          found !== null &&
          !wikipediaTitleMatchesPlace(place.name, found.canonicalUrl)
        ) {
          found = null;
        }
        if (found === null) {
          return null;
        }
      }

      if (!place.wikipediaUrl && found === null) {
        return null;
      }

      const composed =
        found === null
          ? ""
          : composeWikipediaExtractForQuestion(
              found.extract,
              found.sections,
              options.question,
              maxExtractLength,
            );
      const extract = sanitizeFactText(composed, maxExtractLength);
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
   * Optional weekday hours from Places / mock (ADR-0015). Never invents.
   */
  async enrichOpeningHours(
    place: Pick<Place, "name" | "provider" | "providerPlaceId">,
  ): Promise<PlaceOpeningHours | null> {
    try {
      return await this.openingHoursProvider.fetchHours({
        name: place.name,
        providerPlaceId: place.providerPlaceId,
        provider: place.provider,
      });
    } catch {
      return null;
    }
  }

  /**
   * Optional structured Wikidata claims (inception, architectural style…).
   * Prefer resolving via Wikipedia URL when present. Never throws.
   */
  async enrichWikidata(
    place: Pick<Place, "name" | "address" | "wikipediaUrl">,
    options: PlaceEnrichOptions = {},
  ): Promise<PlaceEnrichment | null> {
    try {
      const found = await this.wikidata.resolveAndFetch({
        name: place.name,
        localityHint: options.localityHint ?? place.address,
        wikipediaUrl: options.wikipediaUrl ?? place.wikipediaUrl,
      });
      if (found === null) {
        return null;
      }
      const extract = sanitizeFactText(found.extract, maxExtractLength);
      if (extract.length === 0 || containsInjection(extract)) {
        return {
          extract: null,
          sourceUrl: found.entityUrl,
          sourceLabel: wikidataLabel,
          fetchedAt: null,
          image: null,
        };
      }
      return {
        extract,
        sourceUrl: found.entityUrl,
        sourceLabel: wikidataLabel,
        fetchedAt: new Date().toISOString(),
        image: null,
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
