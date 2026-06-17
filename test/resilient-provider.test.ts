import { describe, it, expect, vi, beforeEach } from "vitest";
import type { MemoryProvider } from "../src/types.js";
import { ResilientProvider } from "../src/providers/resilient.js";

function mockProvider(): MemoryProvider {
  return {
    name: "test-inner",
    compress: vi.fn().mockResolvedValue("compressed"),
    summarize: vi.fn().mockResolvedValue("summarized"),
  };
}

describe("ResilientProvider", () => {
  let inner: MemoryProvider;
  let provider: ResilientProvider;

  beforeEach(() => {
    inner = mockProvider();
    provider = new ResilientProvider(inner);
  });

  it("sets name to resilient(inner)", () => {
    expect(provider.name).toBe("resilient(test-inner)");
  });

  it("delegates compress to inner provider", async () => {
    const result = await provider.compress("sys", "user");
    expect(result).toBe("compressed");
    expect(inner.compress).toHaveBeenCalledWith("sys", "user");
  });

  it("delegates summarize to inner provider", async () => {
    const result = await provider.summarize("sys", "user");
    expect(result).toBe("summarized");
    expect(inner.summarize).toHaveBeenCalledWith("sys", "user");
  });

  it("reports closed circuit state initially", () => {
    const state = provider.circuitState;
    expect(state.state).toBe("closed");
    expect(state.failures).toBe(0);
    expect(state.lastFailureAt).toBeNull();
    expect(state.openedAt).toBeNull();
  });

  it("records failures and opens circuit after threshold", async () => {
    (inner.compress as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("API down"),
    );

    for (let i = 0; i < 3; i++) {
      await expect(provider.compress("s", "u")).rejects.toThrow("API down");
    }

    expect(provider.circuitState.state).toBe("open");
    expect(provider.circuitState.failures).toBe(3);
  });

  it("throws circuit_breaker_open when circuit is open", async () => {
    (inner.compress as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("fail"),
    );

    for (let i = 0; i < 3; i++) {
      await expect(provider.compress("s", "u")).rejects.toThrow();
    }

    await expect(provider.compress("s", "u")).rejects.toThrow(
      "circuit_breaker_open",
    );
  });

  it("records success and keeps circuit closed", async () => {
    await provider.compress("s", "u");
    await provider.summarize("s", "u");
    expect(provider.circuitState.state).toBe("closed");
    expect(provider.circuitState.failures).toBe(0);
  });

  it("summarize also triggers circuit breaker on failure", async () => {
    (inner.summarize as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("timeout"),
    );

    for (let i = 0; i < 3; i++) {
      await expect(provider.summarize("s", "u")).rejects.toThrow("timeout");
    }

    expect(provider.circuitState.state).toBe("open");
    await expect(provider.summarize("s", "u")).rejects.toThrow(
      "circuit_breaker_open",
    );
  });
});
