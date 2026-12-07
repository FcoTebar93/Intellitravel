import { describe, expect, it } from "vitest";
import { classifyIntentByRules } from "./intent-rules.js";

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

  it("Q18: full replan stays plan_trip", () => {
    expect(
      classify(
        "Finalmente solo voy a disponer de un día en Kioto. Reorganiza todo el itinerario priorizando historia, templos y gastronomía.",
      ),
    ).toMatchObject({ intent: "plan_trip" });
  });
});
