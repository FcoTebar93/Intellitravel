import { describe, expect, it, vi } from "vitest";
import {
  GeocodingRequestError,
  NominatimGeocodingProvider,
  nominatimSearchUrl,
} from "./geocoding-provider.js";

describe("NominatimGeocodingProvider", () => {
  const settings = {
    userAgent: "Intellitravel/0.1 (contact: test@example.com)",
  };

  it("returns the first hit and uses the public search endpoint", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            display_name: "Madrid, Comunidad de Madrid, España",
            lat: "40.4168",
            lon: "-3.7038",
          },
        ]),
        { status: 200 },
      ),
    );
    const provider = new NominatimGeocodingProvider(settings, fetchImpl);

    await expect(provider.geocode("Madrid")).resolves.toEqual({
      name: "Madrid, Comunidad de Madrid, España",
      lat: 40.4168,
      lon: -3.7038,
    });
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe(nominatimSearchUrl("Madrid"));
    expect(init?.headers).toMatchObject({
      "user-agent": settings.userAgent,
    });
  });

  it("caches repeated queries without a second HTTP call", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            display_name: "Madrid, España",
            lat: "40.4",
            lon: "-3.7",
          },
        ]),
        { status: 200 },
      ),
    );
    const provider = new NominatimGeocodingProvider(settings, fetchImpl);

    await provider.geocode("Madrid");
    await provider.geocode(" madrid ");
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("returns null when Nominatim finds nothing", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("[]", { status: 200 }));
    const provider = new NominatimGeocodingProvider(settings, fetchImpl);

    await expect(provider.geocode("zzzz-no-place")).resolves.toBeNull();
  });

  it("maps HTTP 429 to rate-limited", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("slow down", { status: 429 }));
    const provider = new NominatimGeocodingProvider(settings, fetchImpl);

    await expect(provider.geocode("Madrid")).rejects.toMatchObject({
      reason: "rate-limited",
    } satisfies Partial<GeocodingRequestError>);
  });

  it("maps a malformed body to malformed", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify([{ display_name: "X" }]), { status: 200 }),
      );
    const provider = new NominatimGeocodingProvider(settings, fetchImpl);

    await expect(provider.geocode("Madrid")).rejects.toMatchObject({
      reason: "malformed",
    } satisfies Partial<GeocodingRequestError>);
  });
});
