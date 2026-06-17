#!/usr/bin/env node
import {
  isSdkChildContext,
  resolveProject,
  REST_URL,
  authHeaders,
  readStdin,
  parseJsonInput,
} from "./_common.js";

const INJECT_CONTEXT = process.env["AGENTMEMORY_INJECT_CONTEXT"] === "true";
const INJECT_TIMEOUT_MS = 1500;
const REGISTER_TIMEOUT_MS = 800;

async function main() {
  const input = await readStdin();
  const data = parseJsonInput(input);
  if (!data) return;

  if (isSdkChildContext(data)) return;

  const sessionId =
    ((data.session_id || data.sessionId) as string) ||
    `ses_${Date.now().toString(36)}`;
  const cwd = (data.cwd as string) || process.cwd();
  const project = resolveProject(data.cwd as string | undefined);

  const url = `${REST_URL}/agentmemory/session/start`;
  const init: RequestInit = {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ sessionId, project, cwd }),
  };

  if (!INJECT_CONTEXT) {
    fetch(url, {
      ...init,
      signal: AbortSignal.timeout(REGISTER_TIMEOUT_MS),
    }).catch(() => {});
    return;
  }

  try {
    const res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(INJECT_TIMEOUT_MS),
    });
    if (res.ok) {
      const result = (await res.json()) as { context?: string };
      if (result.context) {
        process.stdout.write(result.context);
      }
    }
  } catch {
    // silently fail -- don't block Claude Code startup
  }
}

main();
