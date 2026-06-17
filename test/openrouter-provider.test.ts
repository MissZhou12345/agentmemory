import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { OpenRouterProvider } from "../src/providers/openrouter.js";

vi.mock("../src/providers/_fetch.js", () => ({
  fetchWithTimeout: vi.fn(),
}));

import { fetchWithTimeout } from "../src/providers/_fetch.js";

const mockedFetch = fetchWithTimeout as ReturnType<typeof vi.fn>;

describe("OpenRouterProvider", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sets name to openrouter when baseUrl contains openrouter", () => {
    const p = new OpenRouterProvider(
      "key",
      "model",
      1024,
      "https://openrouter.ai/api/v1/chat/completions",
    );
    expect(p.name).toBe("openrouter");
  });

  it("sets name to gemini when baseUrl does not contain openrouter", () => {
    const p = new OpenRouterProvider(
      "key",
      "model",
      1024,
      "https://generativelanguage.googleapis.com/v1beta/chat/completions",
    );
    expect(p.name).toBe("gemini");
  });

  describe("compress", () => {
    it("returns content from successful API response", async () => {
      mockedFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: "compressed text" } }],
        }),
      });

      const p = new OpenRouterProvider(
        "test-key",
        "test-model",
        1024,
        "https://openrouter.ai/api/v1/chat/completions",
      );
      const result = await p.compress("system prompt", "user prompt");
      expect(result).toBe("compressed text");

      expect(mockedFetch).toHaveBeenCalledWith(
        "https://openrouter.ai/api/v1/chat/completions",
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            Authorization: "Bearer test-key",
            "HTTP-Referer": "https://github.com/rohitg00/agentmemory",
          }),
        }),
      );
    });

    it("throws on non-ok response", async () => {
      mockedFetch.mockResolvedValue({
        ok: false,
        status: 429,
        text: async () => "rate limited",
      });

      const p = new OpenRouterProvider(
        "key",
        "model",
        1024,
        "https://openrouter.ai/api/v1/chat/completions",
      );
      await expect(p.compress("s", "u")).rejects.toThrow(
        "openrouter API error (429): rate limited",
      );
    });

    it("throws when response has no content", async () => {
      mockedFetch.mockResolvedValue({
        ok: true,
        json: async () => ({ choices: [] }),
      });

      const p = new OpenRouterProvider(
        "key",
        "model",
        1024,
        "https://openrouter.ai/api/v1/chat/completions",
      );
      await expect(p.compress("s", "u")).rejects.toThrow(
        "openrouter returned unexpected response",
      );
    });

    it("throws when choices is undefined", async () => {
      mockedFetch.mockResolvedValue({
        ok: true,
        json: async () => ({ result: "something else" }),
      });

      const p = new OpenRouterProvider(
        "key",
        "model",
        1024,
        "https://openrouter.ai/api/v1/chat/completions",
      );
      await expect(p.compress("s", "u")).rejects.toThrow(
        "openrouter returned unexpected response",
      );
    });
  });

  describe("summarize", () => {
    it("returns content from successful API response", async () => {
      mockedFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: "summary text" } }],
        }),
      });

      const p = new OpenRouterProvider(
        "key",
        "model",
        1024,
        "https://openrouter.ai/api/v1/chat/completions",
      );
      const result = await p.summarize("sys", "usr");
      expect(result).toBe("summary text");
    });
  });

  it("does not include HTTP-Referer header for non-openrouter URLs", async () => {
    mockedFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: "ok" } }],
      }),
    });

    const p = new OpenRouterProvider(
      "key",
      "model",
      1024,
      "https://generativelanguage.googleapis.com/v1beta/chat/completions",
    );
    await p.compress("s", "u");

    const callArgs = mockedFetch.mock.calls[0][1] as {
      headers: Record<string, string>;
    };
    expect(callArgs.headers).not.toHaveProperty("HTTP-Referer");
  });

  it("sends correct body with model and max_tokens", async () => {
    mockedFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: "ok" } }],
      }),
    });

    const p = new OpenRouterProvider(
      "key",
      "custom-model",
      2048,
      "https://openrouter.ai/api/v1/chat/completions",
    );
    await p.compress("sys prompt", "usr prompt");

    const body = JSON.parse(
      (mockedFetch.mock.calls[0][1] as { body: string }).body,
    );
    expect(body.model).toBe("custom-model");
    expect(body.max_tokens).toBe(2048);
    expect(body.messages).toEqual([
      { role: "system", content: "sys prompt" },
      { role: "user", content: "usr prompt" },
    ]);
  });
});
