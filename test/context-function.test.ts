import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../src/logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("../src/functions/slots.js", () => ({
  isSlotsEnabled: vi.fn().mockResolvedValue(false),
  listPinnedSlots: vi.fn().mockResolvedValue([]),
  renderPinnedContext: vi.fn().mockReturnValue(""),
}));

vi.mock("../src/functions/access-tracker.js", () => ({
  recordAccessBatch: vi.fn(),
}));

import { registerContextFunction } from "../src/functions/context.js";
import type {
  Session,
  CompressedObservation,
  SessionSummary,
  ProjectProfile,
  Lesson,
} from "../src/types.js";
import { KV } from "../src/state/schema.js";
import { isSlotsEnabled, renderPinnedContext } from "../src/functions/slots.js";
import { recordAccessBatch } from "../src/functions/access-tracker.js";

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

describe("registerContextFunction", () => {
  let sdk: ReturnType<typeof mockSdk>;
  let kv: ReturnType<typeof mockKV>;

  beforeEach(() => {
    sdk = mockSdk();
    kv = mockKV();
    vi.clearAllMocks();
    (isSlotsEnabled as ReturnType<typeof vi.fn>).mockResolvedValue(false);
    (renderPinnedContext as ReturnType<typeof vi.fn>).mockReturnValue("");
    registerContextFunction(sdk as never, kv as never, 4000);
  });

  it("returns empty context when no data exists", async () => {
    const result = (await sdk._call("mem::context", {
      sessionId: "s1",
      project: "proj",
    })) as { context: string; blocks: number; tokens: number };

    expect(result.context).toBe("");
    expect(result.blocks).toBe(0);
    expect(result.tokens).toBe(0);
  });

  it("includes project profile in context", async () => {
    const profile: ProjectProfile = {
      project: "proj",
      topConcepts: [
        { concept: "typescript", weight: 10 },
        { concept: "testing", weight: 8 },
      ],
      topFiles: [{ file: "src/index.ts", weight: 5 }],
      conventions: ["Use ESM imports"],
      commonErrors: ["Missing semicolons"],
      updatedAt: new Date().toISOString(),
    };
    await kv.set(KV.profiles, "proj", profile);

    const result = (await sdk._call("mem::context", {
      sessionId: "s1",
      project: "proj",
    })) as { context: string; blocks: number; tokens: number };

    expect(result.context).toContain("Project Profile");
    expect(result.context).toContain("typescript");
    expect(result.context).toContain("src/index.ts");
    expect(result.context).toContain("Use ESM imports");
    expect(result.context).toContain("Missing semicolons");
    expect(result.blocks).toBeGreaterThan(0);
  });

  it("includes lessons in context sorted by score", async () => {
    const lessons: Lesson[] = [
      {
        id: "l1",
        content: "Always run tests",
        confidence: 0.9,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        project: "proj",
      },
      {
        id: "l2",
        content: "Check types before push",
        confidence: 0.5,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        project: "proj",
      },
      {
        id: "l3",
        content: "Deleted lesson",
        confidence: 0.8,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        deleted: true,
      },
    ];
    for (const l of lessons) {
      await kv.set(KV.lessons, l.id, l);
    }

    const result = (await sdk._call("mem::context", {
      sessionId: "s1",
      project: "proj",
    })) as { context: string; blocks: number; tokens: number };

    expect(result.context).toContain("Lessons Learned");
    expect(result.context).toContain("Always run tests");
    expect(result.context).toContain("Check types before push");
    expect(result.context).not.toContain("Deleted lesson");
  });

  it("includes session summaries in context", async () => {
    const session: Session = {
      id: "sess-abc",
      project: "proj",
      cwd: "/repo",
      startedAt: new Date(Date.now() - 3600_000).toISOString(),
      status: "completed",
      observationCount: 5,
    };
    await kv.set(KV.sessions, session.id, session);

    const summary: SessionSummary = {
      sessionId: "sess-abc",
      title: "Fixed bug in parser",
      narrative: "Resolved a parsing edge case.",
      keyDecisions: ["Use regex instead of split"],
      filesModified: ["src/parser.ts"],
      createdAt: new Date().toISOString(),
    };
    await kv.set(KV.summaries, summary.sessionId, summary);

    const result = (await sdk._call("mem::context", {
      sessionId: "different-session",
      project: "proj",
    })) as { context: string; blocks: number; tokens: number };

    expect(result.context).toContain("Fixed bug in parser");
    expect(result.context).toContain("Resolved a parsing edge case");
    expect(result.context).toContain("src/parser.ts");
  });

  it("falls back to observations when no summary exists", async () => {
    const session: Session = {
      id: "sess-obs",
      project: "proj",
      cwd: "/repo",
      startedAt: new Date(Date.now() - 3600_000).toISOString(),
      status: "active",
      observationCount: 2,
    };
    await kv.set(KV.sessions, session.id, session);

    const obs: CompressedObservation = {
      id: "obs-1",
      sessionId: "sess-obs",
      timestamp: new Date().toISOString(),
      type: "decision",
      title: "Chose vitest",
      facts: ["vitest selected for testing"],
      narrative: "Decided to use vitest for unit testing.",
      concepts: ["testing"],
      files: ["test/setup.ts"],
      importance: 8,
    };
    await kv.set(KV.observations("sess-obs"), obs.id, obs);

    const result = (await sdk._call("mem::context", {
      sessionId: "other-session",
      project: "proj",
    })) as { context: string; blocks: number; tokens: number };

    expect(result.context).toContain("Chose vitest");
    expect(result.context).toContain("Decided to use vitest");
  });

  it("excludes current session from context", async () => {
    const session: Session = {
      id: "current",
      project: "proj",
      cwd: "/repo",
      startedAt: new Date().toISOString(),
      status: "active",
      observationCount: 1,
    };
    await kv.set(KV.sessions, session.id, session);

    const summary: SessionSummary = {
      sessionId: "current",
      title: "Current session",
      narrative: "Should not appear.",
      keyDecisions: [],
      filesModified: [],
      createdAt: new Date().toISOString(),
    };
    await kv.set(KV.summaries, "current", summary);

    const result = (await sdk._call("mem::context", {
      sessionId: "current",
      project: "proj",
    })) as { context: string; blocks: number; tokens: number };

    expect(result.context).not.toContain("Current session");
  });

  it("respects token budget by dropping blocks that exceed it", async () => {
    const session: Session = {
      id: "sess-budget",
      project: "proj",
      cwd: "/repo",
      startedAt: new Date(Date.now() - 3600_000).toISOString(),
      status: "completed",
      observationCount: 1,
    };
    await kv.set(KV.sessions, session.id, session);

    const summary: SessionSummary = {
      sessionId: "sess-budget",
      title: "Big summary",
      narrative: "A".repeat(50_000),
      keyDecisions: ["decision"],
      filesModified: ["file.ts"],
      createdAt: new Date().toISOString(),
    };
    await kv.set(KV.summaries, "sess-budget", summary);

    registerContextFunction(sdk as never, kv as never, 100);
    const result = (await sdk._call("mem::context", {
      sessionId: "other",
      project: "proj",
    })) as { context: string; blocks: number; tokens: number };

    expect(result.tokens).toBeLessThanOrEqual(100);
  });

  it("records access for blocks with sourceIds", async () => {
    const lesson: Lesson = {
      id: "l-access",
      content: "Test access tracking",
      confidence: 0.9,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      project: "proj",
    };
    await kv.set(KV.lessons, lesson.id, lesson);

    await sdk._call("mem::context", {
      sessionId: "s1",
      project: "proj",
    });

    expect(recordAccessBatch).toHaveBeenCalled();
  });

  it("includes pinned slot content when slots are enabled", async () => {
    (isSlotsEnabled as ReturnType<typeof vi.fn>).mockResolvedValue(true);
    (renderPinnedContext as ReturnType<typeof vi.fn>).mockReturnValue(
      "## Pinned\nImportant pinned content",
    );

    const result = (await sdk._call("mem::context", {
      sessionId: "s1",
      project: "proj",
    })) as { context: string; blocks: number; tokens: number };

    expect(result.context).toContain("Important pinned content");
  });

  it("wraps context in agentmemory-context XML tags", async () => {
    const lesson: Lesson = {
      id: "l-xml",
      content: "Some lesson",
      confidence: 0.9,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await kv.set(KV.lessons, lesson.id, lesson);

    const result = (await sdk._call("mem::context", {
      sessionId: "s1",
      project: "my-project",
    })) as { context: string; blocks: number; tokens: number };

    expect(result.context).toMatch(
      /^<agentmemory-context project="my-project">/,
    );
    expect(result.context).toMatch(/<\/agentmemory-context>$/);
  });

  it("escapes XML special characters in project name", async () => {
    const lesson: Lesson = {
      id: "l-esc",
      content: "Lesson",
      confidence: 0.9,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await kv.set(KV.lessons, lesson.id, lesson);

    const result = (await sdk._call("mem::context", {
      sessionId: "s1",
      project: 'proj<"test">&',
    })) as { context: string; blocks: number; tokens: number };

    expect(result.context).toContain("proj&lt;&quot;test&quot;&gt;&amp;");
  });

  it("includes lesson context when available", async () => {
    const lesson: Lesson = {
      id: "l-ctx",
      content: "Use feature flags",
      context: "when deploying to production",
      confidence: 0.7,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      project: "proj",
    };
    await kv.set(KV.lessons, lesson.id, lesson);

    const result = (await sdk._call("mem::context", {
      sessionId: "s1",
      project: "proj",
    })) as { context: string; blocks: number; tokens: number };

    expect(result.context).toContain("Use feature flags");
    expect(result.context).toContain("when deploying to production");
  });

  it("uses custom budget when provided in data", async () => {
    const session: Session = {
      id: "sess-custom",
      project: "proj",
      cwd: "/repo",
      startedAt: new Date(Date.now() - 3600_000).toISOString(),
      status: "completed",
      observationCount: 1,
    };
    await kv.set(KV.sessions, session.id, session);

    const summary: SessionSummary = {
      sessionId: "sess-custom",
      title: "Test summary",
      narrative: "X".repeat(5000),
      keyDecisions: ["d"],
      filesModified: ["f.ts"],
      createdAt: new Date().toISOString(),
    };
    await kv.set(KV.summaries, "sess-custom", summary);

    const result = (await sdk._call("mem::context", {
      sessionId: "other",
      project: "proj",
      budget: 50,
    })) as { context: string; blocks: number; tokens: number };

    expect(result.tokens).toBeLessThanOrEqual(50);
  });
});
