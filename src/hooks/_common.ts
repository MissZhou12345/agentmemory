export { isSdkChildContext } from "./sdk-guard.js";
export { resolveProject } from "./_project.js";

export const REST_URL = process.env["AGENTMEMORY_URL"] || "http://localhost:3111";
export const SECRET = process.env["AGENTMEMORY_SECRET"] || "";

export function authHeaders(): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (SECRET) h["Authorization"] = `Bearer ${SECRET}`;
  return h;
}

export async function readStdin(): Promise<string> {
  let input = "";
  for await (const chunk of process.stdin) {
    input += chunk;
  }
  return input;
}

export function parseJsonInput(raw: string): Record<string, unknown> | null {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function parseSessionId(data: Record<string, unknown>): string {
  return ((data.session_id || data.sessionId) as string) || "unknown";
}

export function fireAndForget(exitDelay = 500): void {
  setTimeout(() => process.exit(0), exitDelay).unref();
}
