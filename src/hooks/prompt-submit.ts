#!/usr/bin/env node
import {
  isSdkChildContext,
  resolveProject,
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

  fetch(`${REST_URL}/agentmemory/observe`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      hookType: "prompt_submit",
      sessionId,
      project: resolveProject(data.cwd as string | undefined),
      cwd: (data.cwd as string | undefined) || process.cwd(),
      timestamp: new Date().toISOString(),
      data: { prompt: data.prompt ?? data.userPrompt },
    }),
    signal: AbortSignal.timeout(3000),
  }).catch(() => {});
  fireAndForget();
}

main();
