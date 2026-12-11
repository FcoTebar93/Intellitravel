import { describe, expect, it, vi } from "vitest";
import {
  findMuseumOfficialSite,
  isAllowedOfficialPage,
} from "./museum-official-sites.js";
import {
  extractReadableText,
  HttpOfficialSiteProvider,
  MockOfficialSiteProvider,
} from "./official-site-provider.js";

describe("museum official sites allowlist", () => {
  it("matches curated museum names", () => {
    expect(findMuseumOfficialSite("Kyoto National Museum")?.allowedHost).toBe(
      "www.kyohaku.go.jp",
    );
    expect(findMuseumOfficialSite("Museo Nacional de Tokio")?.allowedHost).toBe(
      "www.tnm.jp",
    );
    expect(findMuseumOfficialSite("Central Bar Valencia")).toBeNull();
  });

  it("rejects a URL that is not the curated page", () => {
    const site = findMuseumOfficialSite("Kyoto National Museum")!;
    expect(isAllowedOfficialPage(site, site.pageUrl)).toBe(true);
    expect(
      isAllowedOfficialPage(site, "https://www.kyohaku.go.jp/eng/other/"),
    ).toBe(false);
  });
});

describe("extractReadableText", () => {
  it("strips scripts and prefers exhibition-looking blocks", () => {
    const html = `
      <html><head><script>evil()</script><style>.x{}</style></head>
      <body>
        <div class="nav">Menu</div>
        <section class="current-exhibition">Special show: Ceramics of Heian</section>
      </body></html>`;
    const text = extractReadableText(html);
    expect(text).toContain("Ceramics of Heian");
    expect(text).not.toContain("evil");
  });

  it("decodes en dash entities in exhibition dates", () => {
    const text = extractReadableText(
      "<div class='exhibition'>April 20&ndash;May 30, 2027</div>",
    );
    expect(text).toContain("April 20–May 30, 2027");
    expect(text).not.toContain("&ndash;");
  });
});

describe("MockOfficialSiteProvider", () => {
  it("returns a fixture extract for a curated museum", async () => {
    await expect(
      new MockOfficialSiteProvider().fetchMuseumPage("Kyoto National Museum"),
    ).resolves.toMatchObject({
      sourceLabel: expect.stringContaining("Kyoto National Museum"),
      extract: expect.stringContaining("Current exhibitions"),
    });
  });
});

describe("HttpOfficialSiteProvider", () => {
  it("fetches only the allowlisted URL and caches the extract", async () => {
    const fetchImpl = vi
      .fn<
        (
          input: string,
          init: { headers: Record<string, string>; signal: AbortSignal },
        ) => Promise<Pick<Response, "ok" | "text" | "status">>
      >()
      .mockResolvedValue({
        ok: true,
        status: 200,
        text: async () =>
          "<html><body><div class='exhibition'>Ongoing exhibition: Gold screens of the Edo period at the museum.</div></body></html>",
      });
    const provider = new HttpOfficialSiteProvider(
      { userAgent: "Intellitravel/test" },
      fetchImpl,
    );

    const first = await provider.fetchMuseumPage("Kyoto National Museum");
    const second = await provider.fetchMuseumPage("Kyoto National Museum");

    expect(first?.extract).toContain("Gold screens");
    expect(second?.extract).toContain("Gold screens");
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(String(fetchImpl.mock.calls[0]![0])).toBe(
      "https://www.kyohaku.go.jp/eng/exhibitions/",
    );
  });

  it("returns null when the page is empty of useful text", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => "<html><body><div></div></body></html>",
    });
    const provider = new HttpOfficialSiteProvider(
      { userAgent: "Intellitravel/test" },
      fetchImpl,
    );

    await expect(
      provider.fetchMuseumPage("Kyoto National Museum"),
    ).resolves.toBe(null);
  });
});
