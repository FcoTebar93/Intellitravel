import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Query,
} from "@nestjs/common";
import {
  placeIdSchema,
  placeSearchQuerySchema,
  type Place,
  type PlaceDetails,
  type PlaceSearchResponse,
} from "@intellitravel/contracts";
import { RequestValidationError } from "../../../infrastructure/http/request-validation.error.js";
import { GetPlace } from "../application/get-place.js";
import { GetPlaceDetails } from "../application/get-place-details.js";
import { SearchPlaces } from "../application/search-places.js";
import { zodDetails } from "../../trips/presentation/zod-details.js";

@Controller("places")
export class PlacesController {
  constructor(
    @Inject(SearchPlaces) private readonly searchPlaces: SearchPlaces,
    @Inject(GetPlace) private readonly getPlace: GetPlace,
    @Inject(GetPlaceDetails) private readonly getPlaceDetails: GetPlaceDetails,
  ) {}

  @Get("search")
  @HttpCode(HttpStatus.OK)
  search(
    @Query() query: Record<string, unknown>,
  ): Promise<PlaceSearchResponse> {
    const parsed = placeSearchQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new RequestValidationError(zodDetails(parsed.error));
    }

    return this.searchPlaces.execute(parsed.data);
  }

  @Get(":placeId/details")
  @HttpCode(HttpStatus.OK)
  details(@Param("placeId") placeId: string): Promise<PlaceDetails> {
    const parsed = placeIdSchema.safeParse(placeId);
    if (!parsed.success) {
      throw new RequestValidationError(zodDetails(parsed.error));
    }

    return this.getPlaceDetails.execute(parsed.data);
  }

  @Get(":placeId")
  @HttpCode(HttpStatus.OK)
  byId(@Param("placeId") placeId: string): Place {
    const parsed = placeIdSchema.safeParse(placeId);
    if (!parsed.success) {
      throw new RequestValidationError(zodDetails(parsed.error));
    }

    return this.getPlace.execute(parsed.data);
  }
}
