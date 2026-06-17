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

const TIMEOUT_MS = 800;

async function main() {
  const input = await readStdin();
  const data = parseJsonInput(input);
  if (!data) return;

  if (isSdkChildContext(data)) return;

  const sessionId = parseSessionId(data);
  const agentId = data.agent_id || data.agentName;
  const agentType = data.agent_type || data.agentDisplayName || data.agentName;

  fetch(`${REST_URL}/agentmemory/observe`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      hookType: "subagent_start",
      sessionId,
      project: resolveProject(data.cwd as string | undefined),
      cwd: (data.cwd as string | undefined) || process.cwd(),
      timestamp: new Date().toISOString(),
      data: {
        agent_id: agentId,
        agent_type: agentType,
      },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => {});
  fireAndForget();
}

main();
