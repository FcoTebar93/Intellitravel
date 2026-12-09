import { describe, expect, it, vi } from "vitest";
import {
  HttpWikidataProvider,
  MockWikidataProvider,
  type WikidataFetchLike,
} from "./wikidata-provider.js";

function jsonResponse(body: unknown, ok = true) {
  return { ok, json: () => Promise.resolve(body) };
}

describe("MockWikidataProvider", () => {
  it("returns structured Kiyomizu facts by name or Wikipedia URL", async () => {
    const provider = new MockWikidataProvider();
    await expect(
      provider.resolveAndFetch({
        name: "Kiyomizu-dera",
        localityHint: "Kyoto",
      }),
    ).resolves.toMatchObject({
      entityId: "Q220533",
      extract: expect.stringMatching(/estilo arquitectónico|fundación|778/i),
    });
    await expect(
      provider.resolveAndFetch({
        name: "Unknown Place",
        localityHint: null,
        wikipediaUrl: "https://es.wikipedia.org/wiki/Kiyomizu-dera",
      }),
    ).resolves.toMatchObject({ entityId: "Q220533" });
    await expect(
      provider.resolveAndFetch({
        name: "Somewhere else",
        localityHint: null,
      }),
    ).resolves.toBeNull();
  });
});

describe("HttpWikidataProvider", () => {
  it("maps inception and architectural style claims into Spanish extract", async () => {
    const fetchImpl = vi.fn<WikidataFetchLike>((input) => {
      const url = String(input);
      if (url.includes("sites=") && url.includes("titles=")) {
        return Promise.resolve(
          jsonResponse({
            entities: {
              Q220533: { type: "item", id: "Q220533" },
            },
          }),
        );
      }
      if (url.includes("ids=Q99")) {
        return Promise.resolve(
          jsonResponse({
            entities: {
              Q99: {
                labels: { es: { value: "arquitectura budista japonesa" } },
              },
            },
          }),
        );
      }
      if (url.includes("ids=Q220533") && url.includes("claims")) {
        return Promise.resolve(
          jsonResponse({
            entities: {
              Q220533: {
                claims: {
                  P571: [
                    {
                      mainsnak: {
                        datavalue: {
                          type: "time",
                          value: { time: "+0778-01-01T00:00:00Z" },
                        },
                      },
                    },
                  ],
                  P149: [
                    {
                      mainsnak: {
                        datavalue: {
                          type: "wikibase-entityid",
                          value: { id: "Q99" },
                        },
                      },
                    },
                  ],
                },
              },
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse({}, false));
    });

    const provider = new HttpWikidataProvider(
      { userAgent: "Test/1.0", minIntervalMs: 0 },
      fetchImpl,
    );

    const found = await provider.resolveAndFetch({
      name: "Kiyomizu-dera",
      localityHint: "Kyoto",
      wikipediaUrl: "https://es.wikipedia.org/wiki/Kiyomizu-dera",
    });

    expect(found).toMatchObject({
      entityId: "Q220533",
      entityUrl: "https://www.wikidata.org/wiki/Q220533",
    });
    expect(found?.extract).toMatch(/778/);
    expect(found?.extract).toMatch(/arquitectura budista japonesa/i);
  });

  it("returns null when Wikidata has no useful claims", async () => {
    const fetchImpl = vi.fn<WikidataFetchLike>(() =>
      Promise.resolve(
        jsonResponse({
          entities: {
            Q1: { claims: {} },
          },
        }),
      ),
    );
    const provider = new HttpWikidataProvider(
      { userAgent: "Test/1.0", minIntervalMs: 0 },
      fetchImpl,
    );

    await expect(
      provider.resolveAndFetch({
        name: "X",
        localityHint: null,
        wikipediaUrl: "https://es.wikipedia.org/wiki/X",
      }),
    ).resolves.toBeNull();
  });
});
