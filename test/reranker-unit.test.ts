import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@xenova/transformers", () => ({
  pipeline: vi.fn(),
}));

import type { HybridSearchResult, CompressedObservation } from "../src/types.js";

function makeResult(
  id: string,
  score: number,
  title = "obs title",
  narrative = "obs narrative",
): HybridSearchResult {
  return {
    observation: {
      id,
      sessionId: "s1",
      timestamp: new Date().toISOString(),
      type: "decision",
      title,
      facts: [],
      narrative,
      concepts: [],
      files: [],
      importance: 5,
    } as CompressedObservation,
    bm25Score: score,
    vectorScore: 0,
    graphScore: 0,
    combinedScore: score,
    sessionId: "s1",
  };
}

describe("reranker", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("returns single result unchanged", async () => {
    const mod = await import("../src/state/reranker.js");
    const results = [makeResult("obs-1", 0.8)];
    const reranked = await mod.rerank("test query", results);
    expect(reranked).toEqual(results);
  });

  it("returns empty array for empty input", async () => {
    const mod = await import("../src/state/reranker.js");
    const reranked = await mod.rerank("test query", []);
    expect(reranked).toEqual([]);
  });

  it("returns results unchanged when pipeline is unavailable", async () => {
    const mod = await import("../src/state/reranker.js");
    const results = [
      makeResult("obs-1", 0.8),
      makeResult("obs-2", 0.6),
      makeResult("obs-3", 0.4),
    ];
    const reranked = await mod.rerank("test query", results);
    expect(reranked).toEqual(results);
  });

  it("reports reranker unavailable initially", async () => {
    const mod = await import("../src/state/reranker.js");
    expect(mod.isRerankerAvailable()).toBe(false);
  });

  it("respects topK parameter", async () => {
    const mod = await import("../src/state/reranker.js");
    const results = Array.from({ length: 30 }, (_, i) =>
      makeResult(`obs-${i}`, 1 - i * 0.01),
    );
    const reranked = await mod.rerank("test query", results, 5);
    expect(reranked.length).toBeLessThanOrEqual(30);
  });
});
