import { decodeHtmlEntities } from "../assistant/place-facts.js";

/**
 * Dependency-free HTML → readable text for scraped place pages.
 *
 * Goals: drop navigation, headers, footers, asides and forms; prefer
 * `<main>` / `<article>`; and discard menu-like lines (link-dense, social
 * links, separator lists, legal notices). The output is still untrusted data:
 * callers sanitize and bound it before it reaches a model.
 */

const linkStart = "\u0001";
const linkEnd = "\u0002";

/** Structural elements that never carry the page's main content. */
const structuralNoiseTags = [
  "nav",
  "header",
  "footer",
  "aside",
  "form",
  "svg",
  "iframe",
  "select",
  "button",
  "dialog",
] as const;

const noiseRoles = new Set([
  "navigation",
  "banner",
  "contentinfo",
  "complementary",
  "search",
  "menu",
  "menubar",
]);

/** class/id tokens (split on non-alphanumerics) that mark navigation chrome. */
const noiseTokens = new Set([
  "nav",
  "navi",
  "navigation",
  "gnav",
  "globalnav",
  "menu",
  "submenu",
  "breadcrumb",
  "breadcrumbs",
  "sns",
  "social",
  "share",
  "sidebar",
  "footer",
  "header",
  "cookie",
  "cookies",
  "banner",
  "lang",
  "language",
  "languages",
  "pagetop",
  "popup",
  "modal",
  "newsletter",
]);

const exhibitionMarker =
  /exhibition|exposici[oó]n|exposicion|exhibits|mostra|current/i;

const boilerplateLine = new RegExp(
  "^(?:home|top|menu|close|search|access|contact(?: us)?|sitemap|site map|privacy(?: policy)?|terms(?: of use)?|language|english|japanese|follow us|share|tweet|facebook|twitter|instagram|youtube|tiktok|line|x|page top|back to top|skip to (?:main )?content|read more|more|news|日本語|中文|한국어|お問い合わせ|サイトマップ|プライバシーポリシー|アクセス|ホーム|メニュー|検索|閉じる)$",
  "i",
);
const legalLine =
  /©|copyright|all rights reserved|\(c\)\s*\d{4}|cookies?\b.*(?:accept|agree|consent|settings)/i;
const socialMentions =
  /\b(?:facebook|twitter|instagram|youtube|tiktok|line)\b/gi;
const navVocabulary = new Set([
  "home",
  "about",
  "access",
  "contact",
  "news",
  "links",
  "menu",
  "shop",
  "faq",
  "sitemap",
  "privacy",
  "policy",
  "english",
  "language",
  "login",
  "search",
  "top",
  "facebook",
  "twitter",
  "instagram",
  "youtube",
  "line",
  "日本語",
  "アクセス",
  "お知らせ",
  "ホーム",
]);
const sentenceEnd = /[.!?。！？]["')\]」』]?$/;
const separatorSplit = /\s*[|｜»›・•·]\s*|\s+[/>]\s+/;

const minContentLength = 24;

export function extractReadableText(html: string): string {
  const base = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<template[\s\S]*?<\/template>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");

  // Strict pass first; if it removes (almost) everything, relax the
  // class/id-based removal that is most prone to false positives.
  const strict = extractFrom(removeNoise(base, true));
  if (strict.length >= minContentLength) {
    return strict;
  }
  const lenient = extractFrom(removeNoise(base, false));
  return lenient.length > strict.length ? lenient : strict;
}

function removeNoise(html: string, byAttributes: boolean): string {
  let result = html;
  for (const tag of structuralNoiseTags) {
    result = removeElements(
      result,
      new RegExp(`<${tag}\\b[^>]*>`, "gi"),
      () => tag,
    );
  }
  if (byAttributes) {
    result = removeElements(
      result,
      /<(div|ul|ol|section|table|dl|span|p)\b[^>]*>/gi,
      (startTag) => (hasNoiseAttributes(startTag) ? tagName(startTag) : null),
    );
  }
  return result;
}

function extractFrom(html: string): string {
  const root = pickRoot(html);
  const focused = pickExhibitionBlock(root) ?? root;
  return linesToText(htmlToLines(focused));
}

/** `<main>`, else all `<article>`s, else `<body>`, else the whole document. */
function pickRoot(html: string): string {
  const main = firstElement(html, "main");
  if (main !== null && visibleLength(main) >= minContentLength) {
    return main;
  }

  const articles = allElements(html, "article");
  const joined = articles.join("\n");
  if (visibleLength(joined) >= minContentLength) {
    return joined;
  }

  return firstElement(html, "body") ?? html;
}

function pickExhibitionBlock(html: string): string | null {
  const pattern = /<(section|article|main|div|ul)\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) !== null) {
    const attributes = [
      attribute(match[0], "class"),
      attribute(match[0], "id"),
    ].join(" ");
    if (!exhibitionMarker.test(attributes)) {
      continue;
    }
    const element = findElement(html, match[1] ?? "div", match.index);
    if (element !== null) {
      const inner = html.slice(element.innerStart, element.innerEnd);
      if (visibleLength(inner) >= 8) {
        return inner;
      }
    }
  }
  return null;
}

interface ElementBounds {
  innerStart: number;
  innerEnd: number;
  end: number;
}

/** Balanced search for the element opened at `openIndex`; null if unclosed. */
function findElement(
  html: string,
  tag: string,
  openIndex: number,
): ElementBounds | null {
  const opener = new RegExp(`<${tag}\\b[^>]*>`, "iy");
  opener.lastIndex = openIndex;
  const open = opener.exec(html);
  if (open === null) {
    return null;
  }
  const innerStart = openIndex + open[0].length;
  if (open[0].endsWith("/>")) {
    return { innerStart, innerEnd: innerStart, end: innerStart };
  }

  const scan = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
  scan.lastIndex = innerStart;
  let depth = 1;
  let match: RegExpExecArray | null;
  while ((match = scan.exec(html)) !== null) {
    if (match[1] === "/") {
      depth -= 1;
      if (depth === 0) {
        return {
          innerStart,
          innerEnd: match.index,
          end: match.index + match[0].length,
        };
      }
    } else if (!match[0].endsWith("/>")) {
      depth += 1;
    }
  }
  return null;
}

/**
 * Removes every element whose start tag matches `startPattern` and for which
 * `resolveTag` returns its tag name. Unclosed elements lose only their start
 * tag, so malformed HTML cannot swallow the whole page.
 */
function removeElements(
  html: string,
  startPattern: RegExp,
  resolveTag: (startTag: string) => string | null,
): string {
  let result = "";
  let cursor = 0;
  startPattern.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = startPattern.exec(html)) !== null) {
    if (match.index < cursor) {
      continue;
    }
    const tag = resolveTag(match[0]);
    if (tag === null) {
      continue;
    }
    const element = findElement(html, tag, match.index);
    result += html.slice(cursor, match.index);
    cursor = element === null ? match.index + match[0].length : element.end;
    startPattern.lastIndex = cursor;
  }
  return result + html.slice(cursor);
}

function firstElement(html: string, tag: string): string | null {
  const open = new RegExp(`<${tag}\\b[^>]*>`, "i").exec(html);
  if (open === null) {
    return null;
  }
  const element = findElement(html, tag, open.index);
  return element === null
    ? null
    : html.slice(element.innerStart, element.innerEnd);
}

function allElements(html: string, tag: string): string[] {
  const found: string[] = [];
  const pattern = new RegExp(`<${tag}\\b[^>]*>`, "gi");
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) !== null) {
    const element = findElement(html, tag, match.index);
    if (element !== null) {
      found.push(html.slice(element.innerStart, element.innerEnd));
      pattern.lastIndex = element.end;
    }
  }
  return found;
}

function tagName(startTag: string): string {
  return /^<([a-z0-9]+)/i.exec(startTag)?.[1]?.toLowerCase() ?? "div";
}

function attribute(startTag: string, name: string): string {
  const match = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i",
  ).exec(startTag);
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? "";
}

function hasNoiseAttributes(startTag: string): boolean {
  const role = attribute(startTag, "role").trim().toLowerCase();
  if (noiseRoles.has(role)) {
    return true;
  }
  const tokens = `${attribute(startTag, "class")} ${attribute(startTag, "id")}`
    .toLowerCase()
    .split(/[^a-z0-9]+/);
  return tokens.some((token) => noiseTokens.has(token));
}

function visibleLength(html: string): number {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim().length;
}

interface RawLine {
  text: string;
  linkChars: number;
  anchors: number;
}

/** Block boundaries become line breaks; anchor text is marked to measure link density. */
function htmlToLines(html: string): RawLine[] {
  const marked = html
    .replace(/<a\b[^>]*>/gi, linkStart)
    .replace(/<\/a\s*>/gi, linkEnd)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(
      /<\/?(?:p|div|li|ul|ol|tr|td|th|h[1-6]|section|article|main|table|dl|dt|dd|blockquote|figure|figcaption|option|label|summary|details)\b[^>]*>/gi,
      "\n",
    )
    .replace(/<[^>]+>/g, " ");

  return decodeHtmlEntities(marked)
    .split(/\n+/)
    .map((raw) => measureLine(raw));
}

function measureLine(raw: string): RawLine {
  let linkChars = 0;
  let anchors = 0;
  let inLink = false;
  let text = "";
  for (const char of raw) {
    if (char === linkStart) {
      inLink = true;
      anchors += 1;
    } else if (char === linkEnd) {
      inLink = false;
    } else {
      text += char;
      if (inLink && char.trim().length > 0) {
        linkChars += 1;
      }
    }
  }
  return { text: text.replace(/\s+/g, " ").trim(), linkChars, anchors };
}

function linesToText(lines: readonly RawLine[]): string {
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    if (line.text.length === 0 || isNoiseLine(line)) {
      continue;
    }
    const key = line.text.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    kept.push(line.text);
  }
  return kept.join(" ");
}

function isNoiseLine(line: RawLine): boolean {
  const { text } = line;
  if (text.length <= 2 || boilerplateLine.test(text) || legalLine.test(text)) {
    return true;
  }

  const hasSentenceEnd = sentenceEnd.test(text);
  const visible = text.replace(/\s+/g, "").length;
  const linkRatio = visible === 0 ? 0 : line.linkChars / visible;
  if (line.anchors >= 1 && linkRatio >= 0.9 && text.length <= 24) {
    return true;
  }
  if (line.anchors >= 3 && linkRatio >= 0.7 && !hasSentenceEnd) {
    return true;
  }

  if ((text.match(socialMentions)?.length ?? 0) >= 2) {
    return true;
  }

  if (!hasSentenceEnd) {
    const parts = text.split(separatorSplit).filter((part) => part.length > 0);
    if (parts.length >= 4 && parts.every((part) => part.length <= 28)) {
      return true;
    }

    const tokens = text.split(/\s+/);
    const navTokens = tokens.filter((token) =>
      navVocabulary.has(token.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")),
    );
    if (navTokens.length >= 3 && navTokens.length * 2 >= tokens.length) {
      return true;
    }
  }

  return false;
}
