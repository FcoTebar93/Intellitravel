import { createHash } from "node:crypto";

export function stablePlaceId(
  provider: "mock" | "osm" | "google",
  providerPlaceId: string,
): string {
  const digest = createHash("sha1")
    .update(`intellitravel:place:${provider}:${providerPlaceId}`)
    .digest();
  const bytes = Buffer.from(digest.subarray(0, 16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function osmSourceUrl(providerPlaceId: string): string | null {
  const match = /^(node|way|relation):(\d+)$/.exec(providerPlaceId);
  if (!match) {
    return null;
  }

  return `https://www.openstreetmap.org/${match[1]}/${match[2]}`;
}
