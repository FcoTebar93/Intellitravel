import { describe, expect, it, vi } from "vitest";
import { GeocodingRequestError } from "./geocoding-provider.js";
import {
  GoogleGeocodingProvider,
  readGoogleGeocode,
  readGooglePlaceText,
} from "./google-geocoding-provider.js";

describe("GoogleGeocodingProvider", () => {
  it("reads the first formatted address", () => {
    expect(
      readGoogleGeocode({
        status: "OK",
        results: [
          {
            formatted_address: "Kioto, Japón",
            geometry: { location: { lat: 35.0116, lng: 135.7681 } },
          },
        ],
      }),
    ).toEqual({ name: "Kioto, Japón", lat: 35.0116, lon: 135.7681 });
  });

  it("returns null when Google has no result", () => {
    expect(readGoogleGeocode({ status: "ZERO_RESULTS", results: [] })).toBe(
      null,
    );
  });

  it("maps quota and denial statuses", () => {
    expect(() =>
      readGoogleGeocode({ status: "OVER_QUERY_LIMIT", results: [] }),
    ).toThrow(GeocodingRequestError);
    expect(() =>
      readGoogleGeocode({ status: "REQUEST_DENIED", results: [] }),
    ).toThrow(GeocodingRequestError);
  });

  it("calls the geocoding endpoint with the key and caches the hit", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        status: "OK",
        results: [
          {
            formatted_address: "Kioto, Japón",
            geometry: { location: { lat: 35, lng: 135 } },
          },
        ],
      }),
    );
    const provider = new GoogleGeocodingProvider(
      { apiKey: "test-key" },
      fetchImpl,
    );

    await expect(provider.geocode("Kioto")).resolves.toMatchObject({
      name: "Kioto, Japón",
    });
    await provider.geocode("Kioto");

    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url] = fetchImpl.mock.calls[0]!;
    const parsed = new URL(String(url));
    expect(parsed.origin + parsed.pathname).toBe(
      "https://maps.googleapis.com/maps/api/geocode/json",
    );
    expect(parsed.searchParams.get("address")).toBe("Kioto");
    expect(parsed.searchParams.get("key")).toBe("test-key");
  });

  it("reads a Places text-search hit", () => {
    expect(
      readGooglePlaceText({
        places: [
          {
            displayName: { text: "Tokio" },
            formattedAddress: "Tokio, Japón",
            location: { latitude: 35.68, longitude: 139.69 },
          },
        ],
      }),
    ).toEqual({ name: "Tokio, Japón", lat: 35.68, lon: 139.69 });
  });

  it("uses Places text search when the Geocoding API denies the key", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ status: "REQUEST_DENIED", results: [] }),
      )
      .mockResolvedValueOnce(
        Response.json({
          places: [
            {
              displayName: { text: "Tokio" },
              formattedAddress: "Tokio, Japón",
              location: { latitude: 35.68, longitude: 139.69 },
            },
          ],
        }),
      );
    const provider = new GoogleGeocodingProvider(
      { apiKey: "test-key" },
      fetchImpl,
    );

    await expect(provider.geocode("tokyo")).resolves.toEqual({
      name: "Tokio, Japón",
      lat: 35.68,
      lon: 139.69,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [url, init] = fetchImpl.mock.calls[1]!;
    expect(String(url)).toBe(
      "https://places.googleapis.com/v1/places:searchText",
    );
    expect(new Headers(init?.headers).get("X-Goog-Api-Key")).toBe("test-key");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      textQuery: "tokyo",
      languageCode: "es",
      maxResultCount: 1,
    });
  });
});
