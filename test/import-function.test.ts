import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../src/logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("../src/functions/access-tracker.js", () => ({
  normalizeAccessLog: vi.fn((raw: unknown) => raw),
}));

import { registerExportImportFunction } from "../src/functions/export-import.js";
import type { ExportData, Session, Memory, SessionSummary } from "../src/types.js";
import { KV } from "../src/state/schema.js";
import { VERSION } from "../src/version.js";

type Handler = (data: unknown) => Promise<unknown>;

function mockKV() {
  const store = new Map<string, Map<string, unknown>>();
  return {
    get: async <T>(scope: string, key: string): Promise<T | null> => {
      return (store.get(scope)?.get(key) as T) ?? null;
    },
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
  const functions = new Map<string, Handler>();
  return {
    registerFunction: (idOrOpts: string | { id: string }, handler: Handler) => {
      const id = typeof idOrOpts === "string" ? idOrOpts : idOrOpts.id;
      functions.set(id, handler);
    },
    registerTrigger: vi.fn(),
    trigger: async (
      idOrInput: string | { function_id: string; payload: unknown },
      data?: unknown,
    ) => {
      const id =
        typeof idOrInput === "string" ? idOrInput : idOrInput.function_id;
      const payload =
        typeof idOrInput === "string" ? data : (idOrInput.payload as unknown);
      const fn = functions.get(id);
      if (!fn) throw new Error(`No function: ${id}`);
      return fn(payload);
    },
    _call: (id: string, payload: unknown) => {
      const fn = functions.get(id);
      if (!fn) throw new Error(`No function: ${id}`);
      return fn(payload);
    },
  };
}

function makeValidExportData(overrides?: Partial<ExportData>): ExportData {
  return {
    version: VERSION,
    exportedAt: new Date().toISOString(),
    sessions: [],
    observations: {},
    memories: [],
    summaries: [],
    ...overrides,
  };
}

describe("mem::import", () => {
  let sdk: ReturnType<typeof mockSdk>;
  let kv: ReturnType<typeof mockKV>;

  beforeEach(() => {
    sdk = mockSdk();
    kv = mockKV();
    vi.clearAllMocks();
    registerExportImportFunction(sdk as never, kv as never);
  });

  it("rejects when exportData is missing", async () => {
    const result = (await sdk._call("mem::import", {})) as {
      success: boolean;
      error: string;
    };
    expect(result.success).toBe(false);
    expect(result.error).toContain("exportData");
  });

  it("rejects when exportData has no version string", async () => {
    const result = (await sdk._call("mem::import", {
      exportData: { sessions: [], observations: {}, memories: [], summaries: [] },
    })) as { success: boolean; error: string };
    expect(result.success).toBe(false);
    expect(result.error).toContain("version");
  });

  it("rejects unsupported export version", async () => {
    const result = (await sdk._call("mem::import", {
      exportData: makeValidExportData({ version: "0.0.1" as never }),
    })) as { success: boolean; error: string };
    expect(result.success).toBe(false);
    expect(result.error).toContain("Unsupported export version");
  });

  it("rejects when sessions is not an array", async () => {
    const data = makeValidExportData();
    (data as Record<string, unknown>).sessions = "not-array";
    const result = (await sdk._call("mem::import", {
      exportData: data,
    })) as { success: boolean; error: string };
    expect(result.success).toBe(false);
    expect(result.error).toContain("sessions must be an array");
  });

  it("rejects when memories is not an array", async () => {
    const data = makeValidExportData();
    (data as Record<string, unknown>).memories = "not-array";
    const result = (await sdk._call("mem::import", {
      exportData: data,
    })) as { success: boolean; error: string };
    expect(result.success).toBe(false);
    expect(result.error).toContain("memories must be an array");
  });

  it("rejects when summaries is not an array", async () => {
    const data = makeValidExportData();
    (data as Record<string, unknown>).summaries = "not-array";
    const result = (await sdk._call("mem::import", {
      exportData: data,
    })) as { success: boolean; error: string };
    expect(result.success).toBe(false);
    expect(result.error).toContain("summaries must be an array");
  });

  it("rejects when observations is not an object", async () => {
    const data = makeValidExportData();
    (data as Record<string, unknown>).observations = "not-obj";
    const result = (await sdk._call("mem::import", {
      exportData: data,
    })) as { success: boolean; error: string };
    expect(result.success).toBe(false);
    expect(result.error).toContain("observations must be an object");
  });

  it("rejects observations as array", async () => {
    const data = makeValidExportData();
    (data as Record<string, unknown>).observations = [];
    const result = (await sdk._call("mem::import", {
      exportData: data,
    })) as { success: boolean; error: string };
    expect(result.success).toBe(false);
    expect(result.error).toContain("observations must be an object");
  });

  it("rejects when too many sessions", async () => {
    const sessions = Array.from({ length: 10_001 }, (_, i) => ({
      id: `s${i}`,
      project: "p",
      cwd: "/",
      startedAt: new Date().toISOString(),
      status: "active" as const,
      observationCount: 0,
    }));
    const result = (await sdk._call("mem::import", {
      exportData: makeValidExportData({ sessions }),
    })) as { success: boolean; error: string };
    expect(result.success).toBe(false);
    expect(result.error).toContain("Too many sessions");
  });

  it("imports sessions, observations, memories, and summaries with merge strategy", async () => {
    const session: Session = {
      id: "sess-1",
      project: "proj",
      cwd: "/repo",
      startedAt: new Date().toISOString(),
      status: "completed",
      observationCount: 1,
    };
    const memory: Memory = {
      id: "mem-1",
      content: "important fact",
      tags: ["test"],
      importance: 8,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      sessionIds: ["sess-1"],
      accessCount: 0,
      isLatest: true,
    };
    const summary: SessionSummary = {
      sessionId: "sess-1",
      title: "Test session",
      narrative: "A test.",
      keyDecisions: [],
      filesModified: [],
      createdAt: new Date().toISOString(),
    };

    const exportData = makeValidExportData({
      sessions: [session],
      observations: {
        "sess-1": [
          {
            id: "obs-1",
            sessionId: "sess-1",
            timestamp: new Date().toISOString(),
            type: "decision" as const,
            title: "Test obs",
            facts: [],
            narrative: "narrative",
            concepts: [],
            files: [],
            importance: 5,
          },
        ],
      },
      memories: [memory],
      summaries: [summary],
    });

    const result = (await sdk._call("mem::import", {
      exportData,
      strategy: "merge",
    })) as {
      success: boolean;
      sessions: number;
      observations: number;
      memories: number;
      summaries: number;
    };

    expect(result.success).toBe(true);
    expect(result.sessions).toBe(1);
    expect(result.observations).toBe(1);
    expect(result.memories).toBe(1);
    expect(result.summaries).toBe(1);
  });

  it("skip strategy skips existing sessions", async () => {
    const session: Session = {
      id: "sess-existing",
      project: "proj",
      cwd: "/repo",
      startedAt: new Date().toISOString(),
      status: "completed",
      observationCount: 0,
    };
    await kv.set(KV.sessions, session.id, session);

    const result = (await sdk._call("mem::import", {
      exportData: makeValidExportData({ sessions: [session] }),
      strategy: "skip",
    })) as { success: boolean; skipped: number; sessions: number };

    expect(result.success).toBe(true);
    expect(result.skipped).toBe(1);
    expect(result.sessions).toBe(0);
  });

  it("replace strategy clears existing data before importing", async () => {
    const existingSession: Session = {
      id: "old-sess",
      project: "proj",
      cwd: "/repo",
      startedAt: new Date().toISOString(),
      status: "completed",
      observationCount: 0,
    };
    await kv.set(KV.sessions, existingSession.id, existingSession);

    const newSession: Session = {
      id: "new-sess",
      project: "proj",
      cwd: "/repo",
      startedAt: new Date().toISOString(),
      status: "active",
      observationCount: 0,
    };

    const result = (await sdk._call("mem::import", {
      exportData: makeValidExportData({ sessions: [newSession] }),
      strategy: "replace",
    })) as { success: boolean; sessions: number };

    expect(result.success).toBe(true);
    expect(result.sessions).toBe(1);
    expect(await kv.get(KV.sessions, "old-sess")).toBeNull();
    expect(await kv.get(KV.sessions, "new-sess")).toEqual(newSession);
  });

  it("defaults to merge strategy when not specified", async () => {
    const result = (await sdk._call("mem::import", {
      exportData: makeValidExportData(),
    })) as { success: boolean; strategy?: string };
    expect(result.success).toBe(true);
  });

  it("imports optional collections (graphNodes, lessons, etc.)", async () => {
    const exportData = makeValidExportData({
      graphNodes: [
        { id: "n1", name: "Entity", type: "concept", observationIds: [], createdAt: new Date().toISOString() },
      ],
      lessons: [
        {
          id: "les1",
          content: "Test lesson",
          confidence: 0.8,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
    });

    const result = (await sdk._call("mem::import", {
      exportData,
    })) as { success: boolean };

    expect(result.success).toBe(true);
    expect(await kv.get(KV.graphNodes, "n1")).toBeTruthy();
    expect(await kv.get(KV.lessons, "les1")).toBeTruthy();
  });

  it("fills missing sessionIds on imported memories", async () => {
    const memory = {
      id: "mem-no-sessids",
      content: "old memory",
      tags: [],
      importance: 5,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      accessCount: 0,
      isLatest: true,
    };

    const result = (await sdk._call("mem::import", {
      exportData: makeValidExportData({ memories: [memory as never] }),
    })) as { success: boolean; memories: number };

    expect(result.success).toBe(true);
    expect(result.memories).toBe(1);
    const imported = await kv.get<Memory>(KV.memories, "mem-no-sessids");
    expect(imported!.sessionIds).toEqual([]);
  });

  it("rejects non-array observation values", async () => {
    const data = makeValidExportData();
    (data.observations as Record<string, unknown>)["sess-1"] = "not-array";
    const result = (await sdk._call("mem::import", {
      exportData: data,
    })) as { success: boolean; error: string };
    expect(result.success).toBe(false);
    expect(result.error).toContain("observation values must be arrays");
  });
});
