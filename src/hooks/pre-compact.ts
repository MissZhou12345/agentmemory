#!/usr/bin/env node
import {
  isSdkChildContext,
  resolveProject,
  REST_URL,
  authHeaders,
  readStdin,
  parseJsonInput,
  parseSessionId,
} from "./_common.js";

async function main() {
  const input = await readStdin();
  const data = parseJsonInput(input);
  if (!data) return;

  if (isSdkChildContext(data)) return;

  const sessionId = parseSessionId(data);
  const project = resolveProject(data.cwd as string | undefined);

  if (process.env["CLAUDE_MEMORY_BRIDGE"] === "true") {
    try {
      await fetch(`${REST_URL}/agentmemory/claude-bridge/sync`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // best-effort
    }
  }

  try {
    const res = await fetch(`${REST_URL}/agentmemory/context`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ sessionId, project, budget: 1500 }),
      signal: AbortSignal.timeout(5000),
    });

    if (res.ok) {
      const result = (await res.json()) as { context?: string };
      if (result.context) {
        process.stdout.write(result.context);
      }
    }
  } catch {
    // best effort -- don't block compaction
  }
}

main();
