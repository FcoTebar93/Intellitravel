import { describe, expect, it } from "vitest";
import {
  asksHowToChange,
  classifyEditCommitment,
  isAdvisoryChangeRequest,
  isApplyConfirmation,
  isDismissConfirmation,
  lacksWriteCommitment,
} from "./edit-commitment.js";
import { classifyIntentByRules } from "./intent-rules.js";

describe("classifyEditCommitment", () => {
  it.each([
    "¿Cómo modificarías el día 2?",
    "¿Qué recomendarías cambiar del itinerario?",
    "Si llueve el día 2, quita el parque",
    "¿Podrías quitar Kiyomizu-dera?",
    "How would you change day 1?",
    "Propón cambios para el día 1",
  ])("proposes for «%s»", (text) => {
    expect(classifyEditCommitment(text)).toBe("propose");
  });

  it.each([
    "Quita Kiyomizu-dera",
    "Elimina el museo y sustituye por Sanjusangen-do",
    "Añade Fushimi Inari al día 2",
    "Mueve Kiyomizu-dera al día 3",
  ])("applies the explicit instruction «%s»", (text) => {
    expect(classifyEditCommitment(text)).toBe("apply");
  });
});

describe("advice wording", () => {
  it("separates conditional wording from a constraint", () => {
    expect(asksHowToChange("¿Cómo modificarías el plan?")).toBe(true);
    expect(asksHowToChange("¿Qué hago si llueve?")).toBe(false);
    expect(isAdvisoryChangeRequest("¿Qué hago si llueve?")).toBe(true);
    expect(isAdvisoryChangeRequest("Quita el museo")).toBe(false);
  });
});

describe("lacksWriteCommitment", () => {
  it.each([
    "¿Qué museos incluye mi itinerario?",
    "Revisa si las duraciones del itinerario son razonables",
    "¿Cómo modificarías el día 2?",
  ])("is true for read/advice «%s»", (text) => {
    expect(lacksWriteCommitment(text)).toBe(true);
  });

  it.each([
    "Quita Kiyomizu-dera",
    "Añade Fushimi Inari al día 2",
    "¿Podría añadir Sanjusangen-do a mi primer día?",
  ])("is false when a strong write verb is present «%s»", (text) => {
    expect(lacksWriteCommitment(text)).toBe(false);
  });
});

describe("isApplyConfirmation", () => {
  it.each([
    "sí",
    "Sí, aplícalo",
    "aplica los cambios",
    "Aplica la propuesta por favor",
    "confirmo",
    "hazlo",
    "adelante",
    "yes, apply",
  ])("confirms with «%s»", (text) => {
    expect(isApplyConfirmation(text)).toBe(true);
  });

  it.each([
    "perfecto, gracias",
    "gracias",
    "ok",
    "sí, y cuéntame de Kiyomizu-dera",
    "¿Qué pasa si aplico los cambios en el día 2 y llueve?",
    "Quita el museo",
    "descarta la propuesta",
    "",
  ])("does not treat «%s» as a confirmation", (text) => {
    expect(isApplyConfirmation(text)).toBe(false);
  });
});

describe("isDismissConfirmation", () => {
  it.each([
    "descarta",
    "descarta la propuesta",
    "Descartar",
    "no gracias",
    "mejor no",
    "cancelar",
    "olvidalo",
    "discard",
  ])("dismisses with «%s»", (text) => {
    expect(isDismissConfirmation(text)).toBe(true);
  });

  it.each([
    "aplica los cambios",
    "sí",
    "no quiero ir al museo",
    "descarta el museo del día 1 y añade otro",
    "",
  ])("does not treat «%s» as a dismiss", (text) => {
    expect(isDismissConfirmation(text)).toBe(false);
  });
});

describe("intent rules for the new capabilities", () => {
  const classify = (text: string, recent: string[] = []) =>
    classifyIntentByRules({
      text,
      hasTrip: true,
      placeIdSelected: false,
      placeNames: ["Kyoto National Museum"],
      recentMessages: recent.map((content) => ({
        role: "assistant" as const,
        content,
      })),
    });

  it.each([
    "¿Cómo modificarías el itinerario si llueve?",
    "Revisa si las duraciones del itinerario son realistas",
    "¿Qué hago si llueve el día 2?",
  ])("routes «%s» to the informational branch", (text) => {
    expect(classify(text).intent).toBe("general_travel_question");
  });

  it("reads replacements as edits", () => {
    expect(
      classify("Elimina el museo y sustituye por Sanjusangen-do").intent,
    ).toBe("modify_itinerary");
    expect(classify("Cambia el museo por el parque").intent).toBe(
      "modify_itinerary",
    );
  });

  it("does not hand the recent place to an edit that names another one", () => {
    expect(
      classify("Añade Sanjusangen-do al día 1", [
        "Kyoto National Museum es un museo.",
      ]).placeNameHint,
    ).toBeNull();
    expect(
      classify("Quita ese", ["Kyoto National Museum es un museo."])
        .placeNameHint,
    ).toBe("Kyoto National Museum");
  });

  it("keeps generation requests as planning", () => {
    expect(classify("Genera un itinerario nuevo").intent).toBe("plan_trip");
  });
});
