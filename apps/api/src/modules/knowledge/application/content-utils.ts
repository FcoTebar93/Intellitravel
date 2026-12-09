import { createHash } from "node:crypto";

export function contentHash(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

export function normalizeUrl(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  try {
    const url = new URL(raw);
    url.hash = "";
    if (url.pathname.endsWith("/") && url.pathname.length > 1) {
      url.pathname = url.pathname.replace(/\/+$/, "");
    }
    return url.toString();
  } catch {
    return null;
  }
}

export function domainOf(raw: string | null | undefined): string | null {
  const normalized = normalizeUrl(raw);
  if (!normalized) {
    return null;
  }
  try {
    return new URL(normalized).hostname;
  } catch {
    return null;
  }
}

/** Split long text into overlapping-ish paragraph chunks. */
export function chunkText(
  content: string,
  maxChunks: number,
  maxChars = 800,
): string[] {
  const cleaned = content.replace(/\s+/g, " ").trim();
  if (cleaned.length === 0) {
    return [];
  }
  if (cleaned.length <= maxChars) {
    return [cleaned];
  }

  const parts: string[] = [];
  let offset = 0;
  while (offset < cleaned.length && parts.length < maxChunks) {
    const end = Math.min(offset + maxChars, cleaned.length);
    let sliceEnd = end;
    if (end < cleaned.length) {
      const space = cleaned.lastIndexOf(" ", end);
      if (space > offset + maxChars / 2) {
        sliceEnd = space;
      }
    }
    const slice = cleaned.slice(offset, sliceEnd).trim();
    if (slice.length > 0) {
      parts.push(slice);
    }
    offset = sliceEnd;
  }
  return parts;
}

export function estimateTokenCount(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}
