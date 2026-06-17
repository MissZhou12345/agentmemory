import { describe, it, expect, vi, beforeEach } from "vitest";
import type {
  CompressedObservation,
  Session,
  Memory,
} from "../src/types.js";
import { registerEvictFunction } from "../src/functions/evict.js";
import { KV } from "../src/state/schema.js";

vi.mock("../src/logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("../src/functions/image-refs.js", () => ({
  decrementImageRef: vi.fn().mockResolvedValue(undefined),
}));

type Store = Map<string, Map<string, unknown>>;
type Handler = (payload: unknown) => unknown | Promise<unknown>;

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function mockKV(store: Store) {
  return {
    get: async <T>(scope: string, key: string): Promise<T | null> =>
      (store.get(scope)?.get(key) as T) ?? null,
    set: async <T>(scope: string, key: string, data: T): Promise<T> => {
      if (!store.has(scope)) store.set(scope, new Map());
      store.get(scope)!.set(key, data);
      return data;
    },
    delete: async (scope: string, key: string): Promise<void> => {
      store.get(scope)?.delete(key);
    },
    list: async <T>(scope: string): Promise<T[]> => {
      const entries = store.get(scope);
      return entries ? (Array.from(entries.values()) as T[]) : [];
    },
  };
}

function mockSdk() {
  const handlers = new Map<string, Handler>();
  return {
    registerFunction: (functionId: string, handler: Handler) => {
      handlers.set(functionId, handler);
    },
    trigger: async (input: { function_id: string; payload: unknown }) => {
      const handler = handlers.get(input.function_id);
      if (!handler) throw new Error(`missing handler: ${input.function_id}`);
      return handler(input.payload);
    },
  };
}

describe("mem::evict — low importance observations", () => {
  it("evicts old observations with importance below threshold", async () => {
    const session: Session = {
      id: "sess-low",
      project: "proj",
      cwd: "/repo",
      startedAt: daysAgo(10),
      status: "completed",
      observationCount: 2,
    };
    const obs: CompressedObservation = {
      id: "obs-low-imp",
      sessionId: "sess-low",
      timestamp: daysAgo(100),
      type: "observation",
      title: "Minor note",
      facts: [],
      narrative: "Unimportant observation.",
      concepts: [],
      files: [],
      importance: 1,
    };
    const store: Store = new Map([
      [KV.sessions, new Map([["sess-low", session]])],
      [KV.summaries, new Map([["sess-low", { sessionId: "sess-low" }]])],
      [KV.observations("sess-low"), new Map([["obs-low-imp", obs]])],
      [KV.config, new Map()],
      [KV.audit, new Map()],
      [KV.memories, new Map()],
    ]);

    const kv = mockKV(store);
    const sdk = mockSdk();
    registerEvictFunction(sdk as never, kv as never);

    const result = (await sdk.trigger({
      function_id: "mem::evict",
      payload: {},
    })) as { lowImportanceObs: number };

    expect(result.lowImportanceObs).toBe(1);
    expect(await kv.get(KV.observations("sess-low"), "obs-low-imp")).toBeNull();
  });

  it("dry run counts but does not delete low importance observations", async () => {
    const session: Session = {
      id: "sess-dry",
      project: "proj",
      cwd: "/repo",
      startedAt: daysAgo(10),
      status: "completed",
      observationCount: 1,
    };
    const obs: CompressedObservation = {
      id: "obs-dry",
      sessionId: "sess-dry",
      timestamp: daysAgo(100),
      type: "observation",
      title: "Minor",
      facts: [],
      narrative: "Low importance.",
      concepts: [],
      files: [],
      importance: 1,
    };
    const store: Store = new Map([
      [KV.sessions, new Map([["sess-dry", session]])],
      [KV.summaries, new Map([["sess-dry", { sessionId: "sess-dry" }]])],
      [KV.observations("sess-dry"), new Map([["obs-dry", obs]])],
      [KV.config, new Map()],
      [KV.audit, new Map()],
      [KV.memories, new Map()],
    ]);

    const kv = mockKV(store);
    const sdk = mockSdk();
    registerEvictFunction(sdk as never, kv as never);

    const result = (await sdk.trigger({
      function_id: "mem::evict",
      payload: { dryRun: true },
    })) as { lowImportanceObs: number; dryRun: boolean };

    expect(result.dryRun).toBe(true);
    expect(result.lowImportanceObs).toBe(1);
    expect(
      await kv.get(KV.observations("sess-dry"), "obs-dry"),
    ).not.toBeNull();
  });
});

describe("mem::evict — expired memories", () => {
  it("evicts memories past their forgetAfter date", async () => {
    const memory: Memory = {
      id: "mem-expired",
      content: "temporary fact",
      tags: [],
      importance: 5,
      createdAt: daysAgo(10),
      updatedAt: daysAgo(10),
      sessionIds: [],
      accessCount: 0,
      isLatest: true,
      forgetAfter: daysAgo(1),
    };
    const store: Store = new Map([
      [KV.sessions, new Map()],
      [KV.summaries, new Map()],
      [KV.config, new Map()],
      [KV.audit, new Map()],
      [KV.memories, new Map([["mem-expired", memory]])],
      [KV.accessLog, new Map()],
    ]);

    const kv = mockKV(store);
    const sdk = mockSdk();
    registerEvictFunction(sdk as never, kv as never);

    const result = (await sdk.trigger({
      function_id: "mem::evict",
      payload: {},
    })) as { expiredMemories: number };

    expect(result.expiredMemories).toBe(1);
    expect(await kv.get(KV.memories, "mem-expired")).toBeNull();
  });

  it("dry run counts expired memories without deleting", async () => {
    const memory: Memory = {
      id: "mem-exp-dry",
      content: "temp",
      tags: [],
      importance: 5,
      createdAt: daysAgo(10),
      updatedAt: daysAgo(10),
      sessionIds: [],
      accessCount: 0,
      isLatest: true,
      forgetAfter: daysAgo(1),
    };
    const store: Store = new Map([
      [KV.sessions, new Map()],
      [KV.summaries, new Map()],
      [KV.config, new Map()],
      [KV.audit, new Map()],
      [KV.memories, new Map([["mem-exp-dry", memory]])],
    ]);

    const kv = mockKV(store);
    const sdk = mockSdk();
    registerEvictFunction(sdk as never, kv as never);

    const result = (await sdk.trigger({
      function_id: "mem::evict",
      payload: { dryRun: true },
    })) as { expiredMemories: number; dryRun: boolean };

    expect(result.dryRun).toBe(true);
    expect(result.expiredMemories).toBe(1);
    expect(await kv.get(KV.memories, "mem-exp-dry")).not.toBeNull();
  });
});

describe("mem::evict — non-latest memories", () => {
  it("evicts old non-latest memories", async () => {
    const memory: Memory = {
      id: "mem-old-nonlatest",
      content: "superseded",
      tags: [],
      importance: 5,
      createdAt: daysAgo(100),
      updatedAt: daysAgo(100),
      sessionIds: [],
      accessCount: 0,
      isLatest: false,
    };
    const store: Store = new Map([
      [KV.sessions, new Map()],
      [KV.summaries, new Map()],
      [KV.config, new Map()],
      [KV.audit, new Map()],
      [KV.memories, new Map([["mem-old-nonlatest", memory]])],
      [KV.accessLog, new Map()],
    ]);

    const kv = mockKV(store);
    const sdk = mockSdk();
    registerEvictFunction(sdk as never, kv as never);

    const result = (await sdk.trigger({
      function_id: "mem::evict",
      payload: {},
    })) as { nonLatestMemories: number };

    expect(result.nonLatestMemories).toBe(1);
    expect(await kv.get(KV.memories, "mem-old-nonlatest")).toBeNull();
  });

  it("keeps recent non-latest memories", async () => {
    const memory: Memory = {
      id: "mem-recent-nonlatest",
      content: "recent superseded",
      tags: [],
      importance: 5,
      createdAt: daysAgo(5),
      updatedAt: daysAgo(5),
      sessionIds: [],
      accessCount: 0,
      isLatest: false,
    };
    const store: Store = new Map([
      [KV.sessions, new Map()],
      [KV.summaries, new Map()],
      [KV.config, new Map()],
      [KV.audit, new Map()],
      [KV.memories, new Map([["mem-recent-nonlatest", memory]])],
    ]);

    const kv = mockKV(store);
    const sdk = mockSdk();
    registerEvictFunction(sdk as never, kv as never);

    const result = (await sdk.trigger({
      function_id: "mem::evict",
      payload: {},
    })) as { nonLatestMemories: number };

    expect(result.nonLatestMemories).toBe(0);
    expect(
      await kv.get(KV.memories, "mem-recent-nonlatest"),
    ).not.toBeNull();
  });
});

describe("mem::evict — project observation cap", () => {
  it("dry run counts cap evictions", async () => {
    const observations = new Map<string, CompressedObservation>();
    for (let i = 0; i < 10_005; i++) {
      const obs: CompressedObservation = {
        id: `obs-${i}`,
        sessionId: "sess-cap",
        timestamp: daysAgo(1),
        type: "observation",
        title: `Obs ${i}`,
        facts: [],
        narrative: `Narrative ${i}`,
        concepts: [],
        files: [],
        importance: Math.floor(Math.random() * 10),
      };
      observations.set(obs.id, obs);
    }
    const session: Session = {
      id: "sess-cap",
      project: "proj",
      cwd: "/repo",
      startedAt: daysAgo(1),
      status: "completed",
      observationCount: 10_005,
    };
    const store: Store = new Map([
      [KV.sessions, new Map([["sess-cap", session]])],
      [KV.summaries, new Map([["sess-cap", { sessionId: "sess-cap" }]])],
      [KV.observations("sess-cap"), observations],
      [KV.config, new Map()],
      [KV.audit, new Map()],
      [KV.memories, new Map()],
    ]);

    const kv = mockKV(store);
    const sdk = mockSdk();
    registerEvictFunction(sdk as never, kv as never);

    const result = (await sdk.trigger({
      function_id: "mem::evict",
      payload: { dryRun: true },
    })) as { capEvictions: number };

    expect(result.capEvictions).toBe(5);
  });
});

describe("mem::evict — defaults to dryRun false", () => {
  it("dryRun defaults to false when not specified", async () => {
    const store: Store = new Map([
      [KV.sessions, new Map()],
      [KV.summaries, new Map()],
      [KV.config, new Map()],
      [KV.audit, new Map()],
      [KV.memories, new Map()],
    ]);

    const kv = mockKV(store);
    const sdk = mockSdk();
    registerEvictFunction(sdk as never, kv as never);

    const result = (await sdk.trigger({
      function_id: "mem::evict",
      payload: {},
    })) as { dryRun: boolean };

    expect(result.dryRun).toBe(false);
  });
});
