import { createHash } from "node:crypto";
import { EMBEDDING_DIMENSIONS } from "../../../infrastructure/database/schema.js";
import type { EmbeddingProvider } from "../domain/embedding-provider.js";

/** Deterministic hash embeddings for tests and offline builds (ADR-0023). */
export class MockEmbeddingProvider implements EmbeddingProvider {
  readonly model = "mock-hash-v1";
  readonly dimensions = EMBEDDING_DIMENSIONS;

  async embed(texts: readonly string[]): Promise<number[][]> {
    return texts.map((text) => hashEmbed(text, this.dimensions));
  }
}

function hashEmbed(text: string, dimensions: number): number[] {
  const digest = createHash("sha256").update(text).digest();
  const values: number[] = [];
  for (let i = 0; i < dimensions; i += 1) {
    const byte = digest[i % digest.length] ?? 0;
    values.push((byte / 255) * 2 - 1);
  }
  const norm = Math.sqrt(values.reduce((sum, n) => sum + n * n, 0)) || 1;
  return values.map((n) => n / norm);
}
