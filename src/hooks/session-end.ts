#!/usr/bin/env node
import {
  isSdkChildContext,
  REST_URL,
  authHeaders,
  readStdin,
  parseJsonInput,
  parseSessionId,
  fireAndForget,
} from "./_common.js";

async function main() {
  const input = await readStdin();
  const data = parseJsonInput(input);
  if (!data) return;

  if (isSdkChildContext(data)) return;

  const sessionId = parseSessionId(data);

  fetch(`${REST_URL}/agentmemory/session/end`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ sessionId }),
    signal: AbortSignal.timeout(30000),
  }).catch(() => {});

  if (process.env["CONSOLIDATION_ENABLED"] === "true") {
    fetch(`${REST_URL}/agentmemory/crystals/auto`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ olderThanDays: 0 }),
      signal: AbortSignal.timeout(60000),
    }).catch(() => {});

    fetch(`${REST_URL}/agentmemory/consolidate-pipeline`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ tier: "all", force: true }),
      signal: AbortSignal.timeout(120000),
    }).catch(() => {});
  }

  if (process.env["CLAUDE_MEMORY_BRIDGE"] === "true") {
    fetch(`${REST_URL}/agentmemory/claude-bridge/sync`, {
      method: "POST",
      headers: authHeaders(),
      signal: AbortSignal.timeout(30000),
    }).catch(() => {});
  }

  fireAndForget(1500);
}

main();
