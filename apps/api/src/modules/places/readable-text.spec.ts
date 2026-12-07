import { describe, expect, it } from "vitest";
import { extractReadableText } from "./readable-text.js";

const kiyomizuPage = `<!doctype html>
<html lang="ja"><head>
  <title>清水寺 | Kiyomizu-dera Official Site</title>
  <script>window.dataLayer = []; track("secret-script");</script>
  <style>.menu { display: none }</style>
</head>
<body>
  <div class="skip"><a href="#main">Skip to main content</a></div>
  <header id="header">
    <div class="header-sns">
      <a href="https://facebook.com/x">Facebook</a>
      <a href="https://twitter.com/x">Twitter</a>
      <a href="https://instagram.com/x">Instagram</a>
      <a href="https://youtube.com/x">YouTube</a>
    </div>
    <div class="lang"><a href="/">日本語</a> <a href="/en/">English</a> <a href="/zh/">中文</a> <a href="/ko/">한국어</a></div>
    <nav id="gnav">
      <ul>
        <li><a href="/">Home</a></li>
        <li><a href="/visit/">Visiting Information</a></li>
        <li><a href="/access/">Access</a></li>
        <li><a href="/events/">Events</a></li>
        <li><a href="/contact/">Contact</a></li>
      </ul>
    </nav>
  </header>
  <main id="main">
    <h1>Kiyomizu-dera</h1>
    <p>Kiyomizu-dera is a Buddhist temple founded in 778 on the eastern hills of Kyoto. Its main hall is famous for a large wooden stage supported by hundreds of pillars.</p>
    <p>The temple belongs to the Historic Monuments of Ancient Kyoto and is especially popular during the cherry blossom and autumn leaf seasons.</p>
    <ul class="menu"><li><a href="/news/">News</a></li><li><a href="/shop/">Shop</a></li></ul>
    <p>Facebook | Twitter | Instagram | YouTube</p>
  </main>
  <aside><h2>Related links</h2><ul><li><a href="/otowa/">Otowa Waterfall</a></li><li><a href="/jishu/">Jishu Shrine</a></li></ul></aside>
  <form action="/search"><label>Search</label><input name="q"><button>Go</button></form>
  <footer>
    <ul><li><a href="/sitemap/">Sitemap</a></li><li><a href="/privacy/">Privacy Policy</a></li></ul>
    <p>Copyright © 2026 Kiyomizu-dera. All rights reserved.</p>
  </footer>
</body></html>`;

const noiseFragments = [
  "Facebook",
  "Twitter",
  "Instagram",
  "YouTube",
  "Home",
  "Access",
  "Contact",
  "Sitemap",
  "Privacy",
  "Copyright",
  "©",
  "日本語",
  "English",
  "Skip to main",
  "Otowa Waterfall",
  "Related links",
  "secret-script",
  "News",
  "Shop",
];

describe("extractReadableText", () => {
  it("keeps the main prose of a Japanese-site page and drops menu and social noise", () => {
    const text = extractReadableText(kiyomizuPage);

    expect(text).toContain("Kiyomizu-dera is a Buddhist temple founded in 778");
    expect(text).toContain("cherry blossom and autumn leaf seasons");
    for (const fragment of noiseFragments) {
      expect(text, fragment).not.toContain(fragment);
    }
  });

  it("drops link-dense menus on pages without semantic landmarks", () => {
    const html = `<html><body>
      <div id="gnav"><ul><li><a>拝観案内</a></li><li><a>アクセス</a></li><li><a>お知らせ</a></li></ul></div>
      <ul class="sns"><li><a>Facebook</a></li><li><a>Instagram</a></li></ul>
      <div id="content">
        <h2>About the temple</h2>
        <p>The wooden stage of the main hall juts out over the hillside and offers wide views of the city.</p>
        <div class="links"><a>Home</a> <a>About</a> <a>Access</a> <a>Contact</a></div>
        <p>Home About Access Contact News</p>
        <p>清水寺 | 拝観案内 | アクセス | お知らせ | English</p>
      </div>
      <div class="footer"><p>© 2026 Kiyomizu-dera</p></div>
    </body></html>`;

    const text = extractReadableText(html);

    expect(text).toContain("The wooden stage of the main hall");
    expect(text).toContain("About the temple");
    expect(text).not.toMatch(
      /Facebook|Instagram|Home|Contact|拝観案内|アクセス|©/,
    );
  });

  it("prefers article content when there is no main element", () => {
    const html = `<body><div>Cookie banner text that should not win here at all</div>
      <article><p>The garden was designed in the Edo period and is open all year round.</p></article>
      <div>Another unrelated block of text outside the article element.</div></body>`;

    const text = extractReadableText(html);

    expect(text).toContain("designed in the Edo period");
    expect(text).not.toContain("unrelated block");
    expect(text).not.toContain("Cookie banner");
  });

  it("removes nested navigation without leaking its inner links", () => {
    const html = `<body><nav><div><nav><a>Inner one</a></nav></div><ul><li><a>Outer two</a></li></ul></nav>
      <main><p>Open from 6:00 to 18:00 every day, including national holidays.</p></main></body>`;

    const text = extractReadableText(html);

    expect(text).toBe(
      "Open from 6:00 to 18:00 every day, including national holidays.",
    );
  });

  it("does not swallow the page when a landmark element is never closed", () => {
    const html = `<body><header><span>Site title</span>
      <p>The museum houses a large collection of ceramics from the Heian period.</p></body>`;

    const text = extractReadableText(html);

    expect(text).toContain("collection of ceramics");
  });

  it("falls back to class-agnostic extraction when the strict pass removes everything", () => {
    const html = `<body><div class="menu-wrapper"><p>Special exhibition on lacquerware opens in spring this year.</p></div></body>`;

    expect(extractReadableText(html)).toContain("lacquerware");
  });

  it("keeps exhibition-looking blocks and decodes entities", () => {
    const html = `<body><div class="news"><a>Latest</a></div>
      <section class="current-exhibition">Autumn show &amp; tea&nbsp;ceremony &ndash; Oct 1&ndash;Nov 30</section></body>`;

    const text = extractReadableText(html);

    expect(text).toBe("Autumn show & tea ceremony – Oct 1–Nov 30");
  });

  it("keeps short prose lines that merely look like lists", () => {
    const html = `<main><p>Open daily from 6 to 18</p><p>Admission 400 yen</p></main>`;

    expect(extractReadableText(html)).toBe(
      "Open daily from 6 to 18 Admission 400 yen",
    );
  });

  it("removes repeated lines and strips every tag", () => {
    const html = `<main><p>Guided tours run every hour on the hour.</p>
      <p>Guided tours run every hour on the hour.</p><img src="x.png" alt="logo"><br/>Tickets are sold at the gate.</main>`;

    const text = extractReadableText(html);

    expect(text).toBe(
      "Guided tours run every hour on the hour. Tickets are sold at the gate.",
    );
    expect(text).not.toMatch(/[<>]/);
  });

  it("returns an empty string for markup without text", () => {
    expect(extractReadableText("<html><body><div></div></body></html>")).toBe(
      "",
    );
  });
});
