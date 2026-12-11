import { Inject, Injectable } from "@nestjs/common";
import {
  type EditItineraryRequest,
  type EditItineraryResponse,
  type Itinerary,
} from "@intellitravel/contracts";
import { GetPlace } from "../../places/application/get-place.js";
import { GetTrip } from "../../trips/application/get-trip.js";
import { ItineraryNotFoundError } from "./itinerary-errors.js";
import { GetCurrentItinerary } from "./get-current-itinerary.js";
import { ModifyItinerary } from "./modify-itinerary.js";

/**
 * UI-facing structured edit. Builds a natural-language command and reuses
 * ModifyItinerary so chat and buttons share the same revision rules.
 */
@Injectable()
export class ApplyItineraryEdit {
  constructor(
    @Inject(GetTrip) private readonly getTrip: GetTrip,
    @Inject(GetCurrentItinerary)
    private readonly getCurrentItinerary: GetCurrentItinerary,
    @Inject(GetPlace) private readonly getPlace: GetPlace,
    @Inject(ModifyItinerary) private readonly modifyItinerary: ModifyItinerary,
  ) {}

  async execute(
    tripId: string,
    request: EditItineraryRequest,
  ): Promise<EditItineraryResponse> {
    const trip = await this.getTrip.execute(tripId);
    const place = this.getPlace.execute(request.placeId);
    const itinerary = await this.loadCurrent(tripId);
    const text = commandText(request, place.name);
    const result = await this.modifyItinerary.execute({
      trip,
      itinerary,
      text,
      placeNameHint: place.name,
      selectedPlace: place,
    });

    if (result.kind === "updated") {
      return {
        reply: result.reply,
        clarification: false,
        itineraryUpdated: true,
        itinerary: result.itinerary,
      };
    }

    return {
      reply: result.reply,
      // UI edits never request a proposal, so only `unchanged` is expected.
      clarification: result.kind === "unchanged" ? result.clarification : false,
      itineraryUpdated: false,
      itinerary,
    };
  }

  private async loadCurrent(tripId: string): Promise<Itinerary | null> {
    try {
      return await this.getCurrentItinerary.execute(tripId);
    } catch (error) {
      if (error instanceof ItineraryNotFoundError) {
        return null;
      }
      throw error;
    }
  }
}

function commandText(request: EditItineraryRequest, placeName: string): string {
  switch (request.action) {
    case "remove":
      return request.dayNumber === undefined
        ? `Quita ${placeName}`
        : `Quita ${placeName} del día ${request.dayNumber}`;
    case "add":
      return `Añade ${placeName} al día ${request.dayNumber}`;
    case "move":
      return `Mueve ${placeName} al día ${request.dayNumber}`;
  }
}
