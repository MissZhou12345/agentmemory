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

  fetch(`${REST_URL}/agentmemory/summarize`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ sessionId }),
    signal: AbortSignal.timeout(120000),
  }).catch(() => {});

  fetch(`${REST_URL}/agentmemory/session/end`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ sessionId }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => {});

  fireAndForget(1500);
}

main();
