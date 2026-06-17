import { describe, it, expect, beforeEach, vi } from "vitest";

let getCounters: typeof import("../src/telemetry/setup.js").getCounters;
let getHistograms: typeof import("../src/telemetry/setup.js").getHistograms;
let initMetrics: typeof import("../src/telemetry/setup.js").initMetrics;

describe("Telemetry setup", () => {
  beforeEach(async () => {
    vi.resetModules();
    const mod = await import("../src/telemetry/setup.js");
    getCounters = mod.getCounters;
    getHistograms = mod.getHistograms;
    initMetrics = mod.initMetrics;
  });

  describe("getCounters before init", () => {
    it("returns no-op counters", () => {
      const c = getCounters();
      expect(c.observationsTotal).toBeDefined();
      expect(c.compressionSuccess).toBeDefined();
      c.observationsTotal.add(1);
      c.compressionSuccess.add(1);
    });

    it("all counter keys are present", () => {
      const c = getCounters();
      const keys = [
        "observationsTotal",
        "compressionSuccess",
        "compressionFailure",
        "searchTotal",
        "dedupSkipped",
        "evictionTotal",
        "circuitBreakerOpen",
        "embeddingSuccess",
        "embeddingFailure",
        "vectorSearchTotal",
        "autoForgetTotal",
        "profileGenerated",
        "claudeBridgeSync",
        "graphExtraction",
        "consolidationRun",
        "teamShare",
        "auditLog",
        "snapshotCreate",
        "governanceDelete",
        "smartSearchFollowupWithinWindow",
        "readerFailureWithEvidence",
      ] as const;
      for (const key of keys) {
        expect(c[key]).toBeDefined();
        expect(typeof c[key].add).toBe("function");
      }
    });
  });

  describe("getHistograms before init", () => {
    it("returns no-op histograms", () => {
      const h = getHistograms();
      expect(h.compressionLatency).toBeDefined();
      h.compressionLatency.record(100);
      h.searchLatency.record(50);
    });

    it("all histogram keys are present", () => {
      const h = getHistograms();
      const keys = [
        "compressionLatency",
        "searchLatency",
        "contextTokens",
        "qualityScore",
        "embeddingLatency",
        "vectorSearchLatency",
      ] as const;
      for (const key of keys) {
        expect(h[key]).toBeDefined();
        expect(typeof h[key].record).toBe("function");
      }
    });
  });

  describe("initMetrics without getMeter", () => {
    it("returns no-op counters and histograms", () => {
      const { counters, histograms } = initMetrics();
      expect(counters.observationsTotal).toBeDefined();
      expect(histograms.compressionLatency).toBeDefined();
      counters.observationsTotal.add(1);
      histograms.compressionLatency.record(10);
    });

    it("getCounters returns initialized counters after init", () => {
      const { counters } = initMetrics();
      const got = getCounters();
      expect(got).toBe(counters);
    });

    it("getHistograms returns initialized histograms after init", () => {
      const { histograms } = initMetrics();
      const got = getHistograms();
      expect(got).toBe(histograms);
    });
  });

  describe("initMetrics with custom getMeter", () => {
    it("creates counters and histograms via meter", () => {
      const addFn = vi.fn();
      const recordFn = vi.fn();
      const meter = {
        createCounter: vi.fn().mockReturnValue({ add: addFn }),
        createHistogram: vi.fn().mockReturnValue({ record: recordFn }),
      };
      const getMeter = vi.fn().mockReturnValue(meter);

      const { counters, histograms } = initMetrics(getMeter);

      expect(getMeter).toHaveBeenCalledWith("agentmemory");
      expect(meter.createCounter).toHaveBeenCalled();
      expect(meter.createHistogram).toHaveBeenCalled();

      counters.observationsTotal.add(5);
      expect(addFn).toHaveBeenCalledWith(5);

      histograms.compressionLatency.record(42);
      expect(recordFn).toHaveBeenCalledWith(42);
    });

    it("creates correct counter names", () => {
      const meter = {
        createCounter: vi.fn().mockReturnValue({ add: vi.fn() }),
        createHistogram: vi.fn().mockReturnValue({ record: vi.fn() }),
      };
      const getMeter = vi.fn().mockReturnValue(meter);

      initMetrics(getMeter);

      const counterNames = meter.createCounter.mock.calls.map(
        (c: unknown[]) => c[0],
      );
      expect(counterNames).toContain("observations.total");
      expect(counterNames).toContain("compression.success");
      expect(counterNames).toContain("circuit_breaker.open");
    });

    it("creates correct histogram names", () => {
      const meter = {
        createCounter: vi.fn().mockReturnValue({ add: vi.fn() }),
        createHistogram: vi.fn().mockReturnValue({ record: vi.fn() }),
      };
      const getMeter = vi.fn().mockReturnValue(meter);

      initMetrics(getMeter);

      const histNames = meter.createHistogram.mock.calls.map(
        (c: unknown[]) => c[0],
      );
      expect(histNames).toContain("compression.latency_ms");
      expect(histNames).toContain("search.latency_ms");
      expect(histNames).toContain("embedding.latency_ms");
    });
  });
});
