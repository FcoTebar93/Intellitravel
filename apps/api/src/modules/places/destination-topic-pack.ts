/**
 * Curated destination topic packs (roadmap D2): explicit, auditable KB for
 * demo destinations. Used as fallback when Wikipedia resolve misses, and for
 * gastronomy/religion themes where a market POI page is not enough.
 * Not a vector index — plain fixtures behind a port.
 */

export interface DestinationTopicHit {
  title: string;
  extract: string;
  /** Canonical public URL when the pack mirrors a known page; otherwise null. */
  url: string | null;
  destinationKeys: readonly string[];
}

export interface DestinationTopicPack {
  lookup(
    query: string,
    destinationHint: string | null,
  ): DestinationTopicHit | null;
}

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const kyotoKeys = [
  "kyoto",
  "kioto",
  "kiyomizu",
  "nishiki",
  "higashiyama",
] as const;

const kyotoTopics: ReadonlyArray<{
  needles: readonly string[];
  hit: DestinationTopicHit;
}> = [
  {
    needles: [
      "religion in japan",
      "religion en japon",
      "budismo",
      "sintoismo",
      "shinto",
      "diferencias entre el budismo",
    ],
    hit: {
      title: "Religión en Japón (budismo y sintoísmo)",
      extract:
        "En Japón el budismo y el sintoísmo han coexistido durante siglos: los templos budistas (tera/dera) y los santuarios sintoístas (jinja) a menudo se visitan en el mismo recorrido. En un itinerario por Kioto, Kiyomizu-dera ilustra la tradición budista; santuarios cercanos permiten contrastar el culto sintoísta sin inventar horarios ni rituales concretos.",
      url: "https://es.wikipedia.org/wiki/Religi%C3%B3n_en_Jap%C3%B3n",
      destinationKeys: kyotoKeys,
    },
  },
  {
    needles: [
      "nishiki market",
      "mercado nishiki",
      "platos tradicionales",
      "gastronom",
      "tsukemono",
    ],
    hit: {
      title: "Gastronomía del mercado Nishiki",
      extract:
        "En el mercado Nishiki de Kioto es habitual probar tsukemono (encurtidos), tofu y yuba, pescado fresco o a la parrilla, dulces tradicionales (wagashi) y té matcha. El mercado concentra puestos de productos locales más que restaurantes de mesa; conviene preguntar al puesto por alérgenos y no asumir menús fijos.",
      url: "https://es.wikipedia.org/wiki/Mercado_Nishiki",
      destinationKeys: kyotoKeys,
    },
  },
  {
    needles: ["sengoku", "periodo sengoku", "samurai", "samurais"],
    hit: {
      title: "Sengoku y samuráis en Kioto",
      extract:
        "El período Sengoku (aprox. 1467–1615) fue una era de conflictos entre clanes; Kioto, sede de la corte, sufrió la guerra de Ōnin y luchas posteriores. Para visitar esa temática en la ciudad suelen recomendarse castillos y residencias (p. ej. el área de Nijō) y templos con historia militar, no museos de arte genéricos.",
      url: "https://es.wikipedia.org/wiki/Per%C3%ADodo_Sengoku",
      destinationKeys: kyotoKeys,
    },
  },
  {
    needles: ["guerra de onin", "onin", "historia de kioto"],
    hit: {
      title: "Guerra de Ōnin",
      extract:
        "La guerra de Ōnin (1467–1477) devastó Kioto y suele marcar el inicio del período Sengoku. Barrios y templos sufrieron incendios; el poder de la corte se debilitó durante décadas.",
      url: "https://es.wikipedia.org/wiki/Guerra_de_%C5%8Cnin",
      destinationKeys: kyotoKeys,
    },
  },
];

function destinationMatches(
  hint: string | null,
  keys: readonly string[],
): boolean {
  if (hint === null || hint.trim().length === 0) {
    // Demo pack may apply when the trip context is Kyoto-only fixtures.
    return true;
  }
  const folded = fold(hint);
  return keys.some((key) => folded.includes(key));
}

export class KyotoDestinationTopicPack implements DestinationTopicPack {
  lookup(
    query: string,
    destinationHint: string | null,
  ): DestinationTopicHit | null {
    const key = fold(query);
    if (key.length < 3) {
      return null;
    }
    for (const entry of kyotoTopics) {
      if (!destinationMatches(destinationHint, entry.hit.destinationKeys)) {
        continue;
      }
      const hitNeedle = entry.needles.some((needle) => {
        const n = fold(needle);
        return key === n || key.includes(n) || n.includes(key.slice(0, 24));
      });
      if (hitNeedle) {
        return entry.hit;
      }
    }
    return null;
  }
}

export const defaultDestinationTopicPack: DestinationTopicPack =
  new KyotoDestinationTopicPack();
