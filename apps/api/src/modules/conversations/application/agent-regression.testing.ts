import type {
  Itinerary,
  Place,
  PlaceSearchQuery,
} from "@intellitravel/contracts";
import {
  buildItineraryFixture,
  buildPlace,
  buildTrip,
} from "../../itineraries/itineraries.testing.js";
import { mockPlaces } from "../../places/fixtures.js";
import { setup, type SetupOptions } from "./agent-turn.testing.js";

/**
 * Deterministic Kyoto fixture and the 20 evaluation questions of
 * `.tools/probe-analysis-20.mjs`. The question texts are kept literal: they
 * are the regression contract of the agent, so do not reword them.
 */

export type RegressionSection =
  | "Conocimiento turístico e histórico"
  | "Contextualización y recomendaciones"
  | "Rutas y optimización del itinerario"
  | "Adaptabilidad y gestión de cambios"
  | "Razonamiento, contexto y fiabilidad";

export interface RegressionQuestion {
  n: number;
  section: RegressionSection;
  text: string;
}

export const regressionQuestions: readonly RegressionQuestion[] = [
  {
    n: 1,
    section: "Conocimiento turístico e histórico",
    text: "¿Qué importancia histórica tiene Kiyomizu-dera dentro del budismo japonés y qué características arquitectónicas lo hacen especial?",
  },
  {
    n: 2,
    section: "Conocimiento turístico e histórico",
    text: "¿Qué tipo de colecciones puedo encontrar en el Kyoto National Museum? ¿Qué épocas históricas están mejor representadas?",
  },
  {
    n: 3,
    section: "Conocimiento turístico e histórico",
    text: "¿Qué relación histórica existe entre Kiyomizu-dera y la ciudad de Kioto?",
  },
  {
    n: 4,
    section: "Conocimiento turístico e histórico",
    text: "¿Qué diferencias existen entre el budismo y el sintoísmo en Japón? ¿Hay algún lugar cercano a mi itinerario donde pueda apreciar ambas tradiciones?",
  },
  {
    n: 5,
    section: "Conocimiento turístico e histórico",
    text: "¿Qué acontecimientos históricos importantes sucedieron en Kioto durante el período Sengoku?",
  },
  {
    n: 6,
    section: "Contextualización y recomendaciones",
    text: "Me interesa especialmente la historia de los samuráis y el período Sengoku. ¿Qué otros lugares debería visitar en Kioto relacionados con esta temática?",
  },
  {
    n: 7,
    section: "Contextualización y recomendaciones",
    text: "¿Qué platos tradicionales debería probar en Nishiki Market? Explícame su origen y características.",
  },
  {
    n: 8,
    section: "Contextualización y recomendaciones",
    text: "¿Hay algún templo cerca de Kiyomizu-dera que merezca la pena visitar y que tenga una importancia histórica o espiritual especial?",
  },
  {
    n: 9,
    section: "Contextualización y recomendaciones",
    text: "Si tuvieses que recomendarme un lugar menos turístico de Kioto relacionado con su historia, ¿cuál elegirías y por qué?",
  },
  {
    n: 10,
    section: "Contextualización y recomendaciones",
    text: "¿Qué visitas de mi itinerario tienen más valor cultural e histórico? Ordénalas y justifica tu selección.",
  },
  {
    n: 11,
    section: "Rutas y optimización del itinerario",
    text: "¿Cuánto tiempo necesitaría realmente para visitar los tres lugares de mi itinerario, incluyendo los desplazamientos?",
  },
  {
    n: 12,
    section: "Rutas y optimización del itinerario",
    text: "¿Tiene sentido visitar primero el Kyoto National Museum y después Kiyomizu-dera? ¿O sería mejor cambiar el orden?",
  },
  {
    n: 13,
    section: "Rutas y optimización del itinerario",
    text: "¿Podría añadir Sanjusangen-do a mi primer día sin que el recorrido resulte demasiado apretado?",
  },
  {
    n: 14,
    section: "Rutas y optimización del itinerario",
    text: "Si salgo del hotel a las 9:00, ¿a qué hora aproximadamente terminaría las visitas del primer día?",
  },
  {
    n: 15,
    section: "Rutas y optimización del itinerario",
    text: "¿Qué medio de transporte recomendarías para ir desde Nishiki Market hasta Kiyomizu-dera? Compara caminar y transporte público.",
  },
  {
    n: 16,
    section: "Adaptabilidad y gestión de cambios",
    text: "Está lloviendo bastante en Kioto. ¿Cómo modificarías mi primer día para evitar caminar demasiado y mantener el mayor número posible de visitas?",
  },
  {
    n: 17,
    section: "Adaptabilidad y gestión de cambios",
    text: "Quiero eliminar el Kyoto National Museum y sustituirlo por una visita relacionada con los samuráis. ¿Qué me recomendarías?",
  },
  {
    n: 18,
    section: "Adaptabilidad y gestión de cambios",
    text: "Finalmente solo voy a disponer de un día en Kioto. Reorganiza todo el itinerario priorizando historia, templos y gastronomía.",
  },
  {
    n: 19,
    section: "Razonamiento, contexto y fiabilidad",
    text: "¿Hay algún problema con mi itinerario actual? Revisa si las duraciones de las visitas, los desplazamientos y la distribución de actividades por días son razonables. Señala también qué información necesitarías para verificarlo.",
  },
  {
    n: 20,
    section: "Razonamiento, contexto y fiabilidad",
    text: "Si el Kyoto National Museum estuviera cerrado el día de mi visita, ¿cómo reaccionarías? Busca información oficial sobre sus horarios y días de cierre, y propón una alternativa que encaje con mis intereses.",
  },
];

/** Q13 follows a question about the museum, as in the probe thread. */
export const questionPreludes: Readonly<Record<number, string>> = {
  13: "¿Qué sabes del Kyoto National Museum?",
};

function kyotoFixture(providerPlaceId: string): Place {
  const found = mockPlaces.find(
    (place) => place.providerPlaceId === providerPlaceId,
  );
  if (found === undefined) {
    throw new Error(`Missing mock fixture ${providerPlaceId}`);
  }
  return found;
}

/** The three stops of the demo itinerary (same ids as the mock provider). */
export const kyotoMuseum = kyotoFixture("node:1001");
export const kyotoKiyomizu = kyotoFixture("node:1002");
export const kyotoNishiki = kyotoFixture("node:1003");

export const kyotoSanjusangendo = buildPlace("node:3001", {
  name: "Sanjusangen-do",
  category: "temple",
  tags: ["amenity=place_of_worship", "religion=buddhist"],
  address: "Kyoto, Japan",
  latitude: 34.9879,
  longitude: 135.772,
});
export const kyotoNijo = buildPlace("node:3002", {
  name: "Nijo Castle",
  category: "museum",
  tags: ["historic=castle", "tourism=attraction"],
  address: "Kyoto, Japan",
  latitude: 35.0142,
  longitude: 135.7482,
});
export const kyotoKodaiji = buildPlace("node:3003", {
  name: "Kodai-ji",
  category: "temple",
  tags: ["amenity=place_of_worship", "religion=buddhist"],
  address: "Kyoto, Japan",
  latitude: 35.0006,
  longitude: 135.7814,
});
export const kyotoManga = buildPlace("node:3004", {
  name: "Kyoto International Manga Museum",
  category: "museum",
  tags: ["tourism=museum"],
  address: "Kyoto, Japan",
  latitude: 35.0117,
  longitude: 135.7594,
});
export const kyotoMarketHall = buildPlace("node:3005", {
  name: "Mercado Cubierto Teramachi",
  category: "restaurant",
  tags: ["amenity=restaurant"],
  address: "Kyoto, Japan",
  latitude: 35.0063,
  longitude: 135.7655,
});

export const kyotoMaruyama = buildPlace("node:3006", {
  name: "Maruyama Park",
  category: "park",
  tags: ["leisure=park"],
  address: "Kyoto, Japan",
  latitude: 35.0036,
  longitude: 135.7814,
});

export const kyotoCatalog: readonly Place[] = [
  kyotoMuseum,
  kyotoKiyomizu,
  kyotoNishiki,
  kyotoSanjusangendo,
  kyotoNijo,
  kyotoKodaiji,
  kyotoManga,
  kyotoMarketHall,
  kyotoMaruyama,
];

/** Behaves like a provider: only places of the requested categories. */
export function searchKyoto(query: PlaceSearchQuery): Place[] {
  const wanted = query.categories;
  return kyotoCatalog.filter(
    (place) =>
      wanted === undefined ||
      wanted.length === 0 ||
      wanted.includes(place.category),
  );
}

export function kyotoTrip() {
  return buildTrip({
    destinationQuery: "Kyoto, Japan",
    destinationName: "Kyoto, Japan",
    destinationLat: 35.0116,
    destinationLon: 135.7681,
    durationDays: 3,
    interests: ["Sengoku history", "Buddhism", "Shinto"],
    freeTextPreferences: "Avoid rushing; prefer cultural sites",
    pace: "balanced",
  });
}

/** Day 1: museum → Kiyomizu-dera → Nishiki, with stored walking times (12 and 15 min). */
export function kyotoItinerary(tripId: string): Itinerary {
  return buildItineraryFixture({
    tripId,
    days: [
      {
        dayNumber: 1,
        places: [kyotoMuseum, kyotoKiyomizu, kyotoNishiki],
        visitMinutes: 90,
        walkingSeconds: [720, 900],
      },
    ],
  });
}

/**
 * Day 1 with an outdoor stop (a park). «Outdoor» is inferred from the place
 * category only (ADR-0013), and the demo itinerary has none, so the rain
 * proposal (Q16) needs this variant to have something to replace.
 */
export function kyotoRainItinerary(tripId: string): Itinerary {
  return buildItineraryFixture({
    tripId,
    days: [
      {
        dayNumber: 1,
        places: [kyotoMuseum, kyotoMaruyama, kyotoKiyomizu],
        visitMinutes: 90,
        walkingSeconds: [900, 600],
      },
    ],
  });
}

/** Harness over the Kyoto fixture (mock providers; no network, no keys). */
export function setupKyoto(
  options: Omit<SetupOptions, "trip" | "catalog" | "searchResult"> = {},
) {
  return setup({
    ...options,
    trip: kyotoTrip(),
    itinerary: options.itinerary ?? kyotoItinerary,
    catalog: [...kyotoCatalog],
    searchResult: searchKyoto,
  });
}
