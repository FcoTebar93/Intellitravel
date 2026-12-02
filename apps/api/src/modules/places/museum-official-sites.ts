/**
 * Allowlist of museum exhibition pages. Only these https hosts/paths may be
 * fetched. Matching is by normalized place name aliases (accents stripped).
 */

export interface MuseumOfficialSite {
  /** Display label for sources (not the museum name). */
  sourceLabel: string;
  /** https URL of the exhibitions / current shows page. */
  pageUrl: string;
  /** Host that must match `pageUrl` (defense in depth). */
  allowedHost: string;
  /** Normalized aliases of the place name (lowercase, no accents). */
  aliases: readonly string[];
}

function normalizeAlias(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Curated list; extend only with verified official museum domains. */
export const museumOfficialSites: readonly MuseumOfficialSite[] = [
  {
    sourceLabel: "Sitio oficial (Kyoto National Museum)",
    pageUrl: "https://www.kyohaku.go.jp/eng/exhibitions/",
    allowedHost: "www.kyohaku.go.jp",
    aliases: [
      "kyoto national museum",
      "museo nacional de kioto",
      "kyoto kokuritsu hakubutsukan",
    ].map(normalizeAlias),
  },
  {
    sourceLabel: "Sitio oficial (Tokyo National Museum)",
    pageUrl: "https://www.tnm.jp/modules/r_free_page/index.php?id=1954",
    allowedHost: "www.tnm.jp",
    aliases: [
      "tokyo national museum",
      "museo nacional de tokio",
      "tokyo kokuritsu hakubutsukan",
      "tnm",
    ].map(normalizeAlias),
  },
  {
    sourceLabel: "Sitio oficial (The Museum of Kyoto)",
    pageUrl: "https://www.bunpaku.or.jp/en/exhi_special",
    allowedHost: "www.bunpaku.or.jp",
    aliases: [
      "the museum of kyoto",
      "museum of kyoto",
      "museo de kioto",
      "kyoto museum",
    ].map(normalizeAlias),
  },
  {
    sourceLabel: "Sitio oficial (Museo de Bellas Artes de Valencia)",
    pageUrl: "https://museobellasartesvalencia.gva.es/es/exposiciones",
    allowedHost: "museobellasartesvalencia.gva.es",
    aliases: [
      "museo de bellas artes de valencia",
      "museu de belles arts de valencia",
      "bellas artes valencia",
    ].map(normalizeAlias),
  },
];

export function findMuseumOfficialSite(
  placeName: string,
): MuseumOfficialSite | null {
  const wanted = normalizeAlias(placeName);
  if (wanted.length < 3) {
    return null;
  }

  for (const site of museumOfficialSites) {
    for (const alias of site.aliases) {
      if (
        wanted === alias ||
        wanted.includes(alias) ||
        (alias.length >= 5 && alias.includes(wanted))
      ) {
        return site;
      }
    }
  }

  return null;
}

/** Rejects any URL that is not the curated page for that allowlist entry. */
export function isAllowedOfficialPage(
  site: MuseumOfficialSite,
  pageUrl: string,
): boolean {
  let url: URL;
  try {
    url = new URL(pageUrl);
  } catch {
    return false;
  }

  return (
    url.protocol === "https:" &&
    url.hostname === site.allowedHost &&
    pageUrl === site.pageUrl
  );
}
