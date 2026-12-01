// Handing a finding to the workspace's own agent, which drafts the fix (a page,
// a comparison, a correction, an outreach email) and reports back through this
// app's API. Nothing is published or sent: the agent drafts, a person decides.

import { createAgents } from "@clawnify/agents";
import { offering } from "@clawnify/knowledge";

export interface PlatformEnv {
  CLAWNIFY_TOKEN?: string;
  /** Off-platform only: where the platform answers (a local stand-in). */
  CLAWNIFY_API_URL?: string;
}

function platformBase(env: PlatformEnv): string {
  return (env.CLAWNIFY_API_URL || "https://provision.clawnify.com").replace(/\/+$/, "");
}

const agentsApi = (env: PlatformEnv) => createAgents({ CLAWNIFY_TOKEN: env.CLAWNIFY_TOKEN, CLAWNIFY_API_URL: env.CLAWNIFY_API_URL ? platformBase(env) : undefined });

export interface Agent {
  id: string;
  name: string;
  status: string;
}

/** Every agent in the workspace, a page of 100 at a time. */
export async function workspaceAgents(env: PlatformEnv): Promise<Agent[]> {
  const out: Agent[] = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const r = await agentsApi(env).list({ limit: 100, offset });
    for (const a of r.servers) if (a.status !== "deleting") out.push({ id: a.id, name: a.name?.trim() || "Agent", status: a.status ?? "" });
    if (!r.page.has_more) break;
  }
  return out;
}

/** This app's id in the workspace, found by its address: the agent calls the app by it. */
export async function selfAppId(env: PlatformEnv, origin: string): Promise<string | null> {
  if (!env.CLAWNIFY_TOKEN) return null;
  try {
    const res = await fetch(`${platformBase(env)}/v1/apps/directory`, { headers: { Authorization: `Bearer ${env.CLAWNIFY_TOKEN}` } });
    if (!res.ok) return null;
    const data = (await res.json()) as { apps?: Array<{ id: string; url: string }> };
    return data.apps?.find((a) => a.url === origin)?.id ?? null;
  } catch {
    return null;
  }
}

/** What the org sells, from the Company Knowledge document pinned in Settings → Brand, when there is one. */
export async function pinnedOffering(env: PlatformEnv): Promise<string> {
  try {
    return (await offering(env))?.body.trim() ?? "";
  } catch {
    return "";
  }
}

/** The instruction an agent gets with a finding. */
export function fixInstruction(app: { id: string | null; url: string }, handoffId: string): string {
  const via = app.id ? `call_app_api with app_id "${app.id}"` : `call_app_api on the OpenVisibility app at ${app.url}`;
  return [
    "OpenVisibility tracks how often AI assistants (ChatGPT, Gemini, Google AI Mode) recommend this business, and found something to fix. The payload holds the finding.",
    `1. Read it in full through ${via}: GET /api/handoffs/${handoffId}. It gives the finding, the questions and answers behind it, the competitors recommended instead and the pages the answers cite.`,
    "2. Draft the fix the finding calls for. Usually one of: a page that answers the buyer's question directly (summary first, real prices, honest comparison); an honest comparison or alternatives page; a correction request to a site that states a wrong fact; a short pitch to the author of a list or thread the answers cite that leaves this business out. Check every fact against the business's own website. Never invent a number, a customer or a feature.",
    `3. Hand it in: PATCH /api/handoffs/${handoffId} { "status": "done", "result": "<the draft, and a line on where it should go>" }. If there is nothing worth drafting, PATCH status "done" with result saying why.`,
    "Never publish a page, post anywhere or send an email: a person reviews the draft and decides.",
  ].join("\n");
}

/** Hands work to an agent; a sleeping one is woken for it. Returns the platform's task id. */
export async function handToAgent(env: PlatformEnv, agentId: string, instruction: string, payload: unknown, key: string): Promise<string> {
  return (await agentsApi(env).dispatch({ instruction, server_id: agentId, payload, idempotency_key: key })).task_id;
}
