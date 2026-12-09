import { describe, expect, it, vi } from "vitest";
import {
  GoogleOpeningHoursProvider,
  mapGoogleOpeningHours,
  MockOpeningHoursProvider,
  normalizeGooglePlaceId,
  type OpeningHoursFetchLike,
} from "./opening-hours-provider.js";

describe("MockOpeningHoursProvider", () => {
  it("returns Kyoto National Museum weekday hours", async () => {
    const provider = new MockOpeningHoursProvider();
    await expect(
      provider.fetchHours({
        name: "Kyoto National Museum",
        providerPlaceId: "node:1001",
        provider: "mock",
      }),
    ).resolves.toMatchObject({
      openNow: null,
      weekdayText: expect.arrayContaining([
        expect.stringMatching(/lunes: cerrado/i),
        expect.stringMatching(/martes: 09:00/i),
      ]),
    });
    await expect(
      provider.fetchHours({
        name: "Unknown",
        providerPlaceId: null,
        provider: "mock",
      }),
    ).resolves.toBeNull();
  });
});

describe("mapGoogleOpeningHours", () => {
  it("maps weekdayDescriptions and openNow", () => {
    expect(
      mapGoogleOpeningHours({
        regularOpeningHours: {
          weekdayDescriptions: [
            "Monday: Closed",
            "Tuesday: 9:00 AM – 5:00 PM",
          ],
        },
        currentOpeningHours: { openNow: false },
        googleMapsUri: "https://maps.google.com/?cid=1",
      }),
    ).toMatchObject({
      openNow: false,
      sourceLabel: "Horarios (Google Maps Platform)",
      weekdayText: ["Monday: Closed", "Tuesday: 9:00 AM – 5:00 PM"],
    });
  });

  it("returns null without weekday text", () => {
    expect(mapGoogleOpeningHours({ currentOpeningHours: { openNow: true } })).toBeNull();
  });
});

describe("GoogleOpeningHoursProvider", () => {
  it("fetches Place Details when provider is google", async () => {
    const fetchImpl = vi.fn<OpeningHoursFetchLike>(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            regularOpeningHours: {
              weekdayDescriptions: ["Monday: 10:00 AM – 6:00 PM"],
            },
            currentOpeningHours: { openNow: true },
            googleMapsUri: "https://maps.google.com/?cid=2",
          }),
      }),
    );
    const provider = new GoogleOpeningHoursProvider(
      { apiKey: "test-key", minIntervalMs: 0 },
      fetchImpl,
    );

    const hours = await provider.fetchHours({
      name: "Museum",
      providerPlaceId: "places/ChIJtest",
      provider: "google",
    });
    expect(hours?.weekdayText[0]).toMatch(/Monday/);
    expect(hours?.openNow).toBe(true);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain(
      "places.googleapis.com/v1/places/ChIJtest",
    );
  });

  it("skips non-google providers", async () => {
    const fetchImpl = vi.fn<OpeningHoursFetchLike>();
    const provider = new GoogleOpeningHoursProvider(
      { apiKey: "test-key", minIntervalMs: 0 },
      fetchImpl,
    );
    await expect(
      provider.fetchHours({
        name: "X",
        providerPlaceId: "node:1",
        provider: "osm",
      }),
    ).resolves.toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("normalizeGooglePlaceId", () => {
  it("strips the places/ prefix", () => {
    expect(normalizeGooglePlaceId("places/ChIJ1")).toBe("ChIJ1");
    expect(normalizeGooglePlaceId("ChIJ1")).toBe("ChIJ1");
    expect(normalizeGooglePlaceId(null)).toBeNull();
  });
});
