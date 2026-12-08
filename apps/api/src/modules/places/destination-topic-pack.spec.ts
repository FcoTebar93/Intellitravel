import { describe, expect, it } from "vitest";
import { KyotoDestinationTopicPack } from "./destination-topic-pack.js";

describe("KyotoDestinationTopicPack", () => {
  const pack = new KyotoDestinationTopicPack();

  it("resolves budismo/sintoísmo for Kyoto", () => {
    const hit = pack.lookup(
      "diferencias entre el budismo y el sintoismo",
      "Kyoto, Japan",
    );
    expect(hit?.title).toMatch(/Religi/i);
    expect(hit?.extract).toMatch(/Kiyomizu/i);
  });

  it("resolves Nishiki dishes", () => {
    const hit = pack.lookup(
      "platos tradicionales Nishiki Market",
      "Kioto",
    );
    expect(hit?.extract).toMatch(/tsukemono/i);
  });

  it("resolves Sengoku / samurai theme", () => {
    const hit = pack.lookup("lugares de samurais Sengoku", "Kyoto");
    expect(hit?.extract).toMatch(/Nij/i);
  });
});
