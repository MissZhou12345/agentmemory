#!/usr/bin/env node
import {
  isSdkChildContext,
  resolveProject,
  REST_URL,
  authHeaders,
  readStdin,
  parseJsonInput,
  fireAndForget,
} from "./_common.js";

async function main() {
  const input = await readStdin();
  const data = parseJsonInput(input);
  if (!data) return;

  if (isSdkChildContext(data)) return;

  const sessionId = (data.session_id as string) || "unknown";

  fetch(`${REST_URL}/agentmemory/observe`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      hookType: "task_completed",
      sessionId,
      project: resolveProject(data.cwd as string | undefined),
      cwd: (data.cwd as string | undefined) || process.cwd(),
      timestamp: new Date().toISOString(),
      data: {
        task_id: data.task_id,
        task_subject: data.task_subject,
        task_description: typeof data.task_description === "string"
          ? data.task_description.slice(0, 2000)
          : "",
        teammate_name: data.teammate_name,
        team_name: data.team_name,
      },
    }),
    signal: AbortSignal.timeout(2000),
  }).catch(() => {});
  fireAndForget();
}

main();
