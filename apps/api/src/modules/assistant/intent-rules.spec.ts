import { describe, expect, it } from "vitest";
import {
  classifyIntentByRules,
  reconcileRemoteIntent,
} from "./intent-rules.js";

const places = [
  "Kyoto National Museum",
  "Kiyomizu-dera",
  "Nishiki Market Restaurant",
];

function classify(text: string) {
  return classifyIntentByRules({
    text,
    hasTrip: true,
    placeIdSelected: false,
    placeNames: places,
    recentMessages: [],
  });
}

describe("classifyIntentByRules overrides", () => {
  it("Q4: cultural question near the itinerary is not plan_trip", () => {
    expect(
      classify(
        "¿Qué diferencias existen entre el budismo y el sintoísmo en Japón? ¿Hay algún lugar cercano a mi itinerario donde pueda apreciar ambas tradiciones?",
      ),
    ).toMatchObject({ intent: "general_travel_question" });
  });

  it("Q12: visit order is a trip question, not ask_about_place", () => {
    expect(
      classify(
        "¿Tiene sentido visitar primero el Kyoto National Museum y después Kiyomizu-dera? ¿O sería mejor cambiar el orden?",
      ),
    ).toMatchObject({ intent: "general_travel_question" });
  });

  it("Q5: Sengoku theme with a trip is not unknown", () => {
    expect(
      classify(
        "¿Qué acontecimientos históricos importantes sucedieron en Kioto durante el período Sengoku?",
      ),
    ).toMatchObject({ intent: "general_travel_question" });
  });

  it("Q8: temple near a named stop is a trip recommendation, not place guide", () => {
    expect(
      classify(
        "¿Hay algún templo cerca de Kiyomizu-dera que merezca la pena visitar y que tenga una importancia histórica o espiritual especial?",
      ),
    ).toMatchObject({ intent: "general_travel_question", placeNameHint: null });
  });

  it("Q6: samurai theme asks for other places, not a place guide", () => {
    expect(
      classify(
        "Me interesa especialmente la historia de los samuráis y el período Sengoku. ¿Qué otros lugares debería visitar en Kioto relacionados con esta temática?",
      ),
    ).toMatchObject({ intent: "general_travel_question", placeNameHint: null });
  });

  it("Q9: offbeat historic tip is a trip question", () => {
    expect(
      classify(
        "Si tuvieses que recomendarme un lugar menos turístico de Kioto relacionado con su historia, ¿cuál elegirías y por qué?",
      ),
    ).toMatchObject({ intent: "general_travel_question", placeNameHint: null });
  });

  it("Q10: cultural ranking of itinerary stops is a trip question", () => {
    expect(
      classify(
        "¿Qué visitas de mi itinerario tienen más valor cultural e histórico? Ordénalas y justifica tu selección.",
      ),
    ).toMatchObject({ intent: "general_travel_question" });
  });

  it("Q17: advisory replacement asks for suggestions, not modify_itinerary", () => {
    expect(
      classify(
        "Quiero eliminar el Kyoto National Museum y sustituirlo por una visita relacionada con los samuráis. ¿Qué me recomendarías?",
      ),
    ).toMatchObject({ intent: "general_travel_question", placeNameHint: null });
  });

  it("Q3: inventory of itinerary museums is not modify_itinerary despite «incluye»", () => {
    expect(
      classify(
        "¿Qué museos incluye mi itinerario y qué información tienes sobre ellos?",
      ),
    ).toMatchObject({ intent: "general_travel_question", placeNameHint: null });
  });

  it("still classifies an imperative include as modify_itinerary", () => {
    expect(
      classify("Incluye el Kyoto National Museum en el día 1"),
    ).toMatchObject({ intent: "modify_itinerary" });
  });

  it("frontier: review of the plan is not modify_itinerary", () => {
    expect(
      classify(
        "¿Hay algún problema con mi itinerario actual? Revisa si las duraciones son razonables.",
      ),
    ).toMatchObject({ intent: "general_travel_question" });
  });

  it("Q18: full replan stays plan_trip", () => {
    expect(
      classify(
        "Finalmente solo voy a disponer de un día en Kioto. Reorganiza todo el itinerario priorizando historia, templos y gastronomía.",
      ),
    ).toMatchObject({ intent: "plan_trip" });
  });
});

describe("reconcileRemoteIntent", () => {
  it("forces write when rules say modify", () => {
    const result = reconcileRemoteIntent({
      text: "Quita el museo",
      ruled: {
        intent: "modify_itinerary",
        placeNameHint: "Kyoto National Museum",
      },
      model: { intent: "general_travel_question", placeNameHint: null },
    });
    expect(result).toMatchObject({
      resolution: "override_rules_write",
      classification: { intent: "modify_itinerary" },
    });
  });

  it("forces read when rules say general and model says modify", () => {
    const result = reconcileRemoteIntent({
      text: "¿Qué museos incluye mi itinerario?",
      ruled: { intent: "general_travel_question", placeNameHint: null },
      model: { intent: "modify_itinerary", placeNameHint: null },
    });
    expect(result).toMatchObject({
      resolution: "override_rules_read",
      classification: { intent: "general_travel_question" },
    });
  });

  it("forces plan when rules say plan_trip", () => {
    const result = reconcileRemoteIntent({
      text: "Reorganiza todo el itinerario",
      ruled: { intent: "plan_trip", placeNameHint: null },
      model: { intent: "general_travel_question", placeNameHint: null },
    });
    expect(result).toMatchObject({
      resolution: "override_rules_plan",
      classification: { intent: "plan_trip" },
    });
  });

  it("keeps the model when there is no frontier conflict", () => {
    const result = reconcileRemoteIntent({
      text: "¿Qué es Kiyomizu-dera?",
      ruled: { intent: "ask_about_place", placeNameHint: "Kiyomizu-dera" },
      model: { intent: "ask_about_place", placeNameHint: "Kiyomizu-dera" },
    });
    expect(result.resolution).toBe("model");
  });
});
