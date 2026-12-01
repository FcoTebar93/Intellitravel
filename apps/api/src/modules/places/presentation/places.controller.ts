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
  type PlaceSearchResponse,
} from "@travelmind/contracts";
import { RequestValidationError } from "../../../infrastructure/http/request-validation.error.js";
import { GetPlace } from "../application/get-place.js";
import { SearchPlaces } from "../application/search-places.js";
import { zodDetails } from "../../trips/presentation/zod-details.js";

@Controller("places")
export class PlacesController {
  constructor(
    @Inject(SearchPlaces) private readonly searchPlaces: SearchPlaces,
    @Inject(GetPlace) private readonly getPlace: GetPlace,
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
