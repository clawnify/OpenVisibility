// Where answers come from. ChatGPT, Gemini and Google AI Mode are read through
// DataForSEO, which returns what each consumer app shows a person (the answer
// text and the sources it cites), not a raw model API call. The built-in engine
// asks a model with web search through the Clawnify model endpoint, for
// workspaces without DataForSEO; it is labelled as an API answer everywhere.
//
// DataForSEO endpoints and fields were read from its published OpenAPI spec
// (github.com/dataforseo/OpenApiDocumentation) on 2026-12-01.

import { connect, describe, type ConnectionsEnv } from "@clawnify/connections";
import { cleanCitations, type Citation } from "./score.js";
import { complete, type AiEnv } from "./model.js";

export type EngineId = "chatgpt" | "gemini" | "google_ai_mode" | "web";

export interface EngineInfo {
  id: EngineId;
  label: string;
  /** What the answer is: the consumer app a buyer sees, or an API stand-in. */
  surface: "app" | "api";
  needs: "dataforseo" | null;
}

export const ENGINES: Record<EngineId, EngineInfo> = {
  chatgpt: { id: "chatgpt", label: "ChatGPT", surface: "app", needs: "dataforseo" },
  gemini: { id: "gemini", label: "Gemini", surface: "app", needs: "dataforseo" },
  google_ai_mode: { id: "google_ai_mode", label: "Google AI Mode", surface: "app", needs: "dataforseo" },
  web: { id: "web", label: "AI with web search (API)", surface: "api", needs: null },
};

export const isEngine = (v: unknown): v is EngineId => typeof v === "string" && v in ENGINES;

export const DATAFORSEO = "dataforseo";

export async function dataforseoConnected(env: ConnectionsEnv): Promise<boolean> {
  const all = await describe(env, undefined, [{ service: DATAFORSEO, as: "integration" as const }]);
  return all.some((s) => s.id === DATAFORSEO && s.connected);
}

const PATHS: Record<Exclude<EngineId, "web">, { post: string; get: string }> = {
  chatgpt: { post: "/v3/ai_optimization/chat_gpt/llm_scraper/task_post", get: "/v3/ai_optimization/chat_gpt/llm_scraper/task_get/advanced/" },
  gemini: { post: "/v3/ai_optimization/gemini/llm_scraper/task_post", get: "/v3/ai_optimization/gemini/llm_scraper/task_get/advanced/" },
  google_ai_mode: { post: "/v3/serp/google/ai_mode/task_post", get: "/v3/serp/google/ai_mode/task_get/advanced/" },
};

interface DfsTask {
  id?: string;
  status_code?: number;
  status_message?: string;
  /** What was posted, echoed back: the tag is here, as `data.tag`. */
  data?: { tag?: string | null } | null;
  result?: unknown[] | null;
}
export interface DfsResponse {
  status_code?: number;
  status_message?: string;
  tasks?: DfsTask[] | null;
}

/** A DataForSEO task status that means "not finished yet": in queue, or handed to a worker. */
const IN_PROGRESS = new Set([40601, 40602]);

export interface Market {
  location_code: number;
  language_code: string;
}

/** One question to post: `tag` comes back with the task, to match it to its answer row. */
export interface Ask {
  tag: string;
  prompt: string;
}

/**
 * Posts up to 100 questions to one DataForSEO engine in one request (its limit
 * per call). Returns the task id for each tag that was accepted, and the error
 * for each that was refused.
 */
export async function postTasks(env: ConnectionsEnv, engine: Exclude<EngineId, "web">, asks: Ask[], market: Market): Promise<Map<string, { taskId?: string; error?: string }>> {
  if (!asks.length) return new Map();
  const body = asks.map((a) => ({ keyword: a.prompt.slice(0, 2000), location_code: market.location_code, language_code: market.language_code, tag: a.tag }));
  const data = (await connect(DATAFORSEO, env).rawRequest({ method: "POST", endpoint: PATHS[engine].post, body })) as DfsResponse;
  return readPosted(data);
}

/** Each posted question's task id, or why it was refused, by the tag it was posted with. */
export function readPosted(data: DfsResponse): Map<string, { taskId?: string; error?: string }> {
  if (data?.status_code !== 20000) throw new Error(`DataForSEO refused the request: ${data?.status_message ?? "no answer"}`);
  const out = new Map<string, { taskId?: string; error?: string }>();
  for (const t of data.tasks ?? []) {
    const tag = t.data?.tag;
    if (!tag) continue;
    if (t.status_code === 20100 && t.id) out.set(tag, { taskId: t.id });
    else out.set(tag, { error: t.status_message ?? `status ${t.status_code}` });
  }
  return out;
}

export type Fetched = { state: "waiting" } | { state: "failed"; error: string } | { state: "done"; text: string; citations: Citation[] };

interface ScraperResult {
  markdown?: string | null;
  sources?: Array<{ url?: string | null; domain?: string | null; title?: string | null }> | null;
  search_results?: Array<{ url?: string | null; domain?: string | null; title?: string | null }> | null;
  items?: Array<{ type?: string; markdown?: string | null; references?: Array<{ url?: string | null; domain?: string | null; title?: string | null }> | null }> | null;
}

/** Removes AI Mode's highlight markers, keeping a space where two words would otherwise run together. */
export function stripHighlights(text: string): string {
  return text.replace(/\s*`?\s*\[Highlight (?:start|end)\]\s*`?\s*/g, (m, at: number, all: string) => {
    const before = all[at - 1] ?? "";
    const after = all[at + m.length] ?? "";
    return /\w/.test(before) && /\w/.test(after) ? " " : "";
  });
}

/** The answer text and its cited sources, from a finished task's first result. */
export function readResult(engine: Exclude<EngineId, "web">, result: unknown): { text: string; citations: Citation[] } {
  const r = (result ?? {}) as ScraperResult;
  if (engine === "google_ai_mode") {
    const blocks = (r.items ?? []).filter((i) => i.markdown);
    return {
      // AI Mode marks the passage Google highlights as `[Highlight start] … [Highlight end]`, in backticks.
      text: blocks.map((i) => stripHighlights(i.markdown!).trim()).join("\n\n"),
      citations: cleanCitations(blocks.flatMap((i) => i.references ?? [])),
    };
  }
  // ChatGPT cites through `sources`; a search it ran without citing is in `search_results`, which is not a citation.
  return { text: (r.markdown ?? "").trim(), citations: cleanCitations(r.sources ?? []) };
}

/** One posted task's answer, if it is ready. */
export async function fetchTask(env: ConnectionsEnv, engine: Exclude<EngineId, "web">, taskId: string): Promise<Fetched> {
  const data = (await connect(DATAFORSEO, env).rawRequest({ method: "GET", endpoint: PATHS[engine].get + encodeURIComponent(taskId) })) as DfsResponse;
  const task = data?.tasks?.[0];
  if (!task) return { state: "failed", error: data?.status_message ?? "DataForSEO returned no task" };
  if (task.status_code && IN_PROGRESS.has(task.status_code)) return { state: "waiting" };
  if (task.status_code !== 20000) return { state: "failed", error: task.status_message ?? `status ${task.status_code}` };
  const { text, citations } = readResult(engine, task.result?.[0]);
  if (!text) return { state: "failed", error: "The engine returned no answer for this question" };
  return { state: "done", text, citations };
}

/**
 * The built-in engine: a model answers with a web search, as an assistant
 * would for a person. Its sources are the links it ends with. An API stand-in,
 * never presented as what a consumer app showed.
 */
export async function askWeb(env: AiEnv, prompt: string, market: Market): Promise<{ text: string; citations: Citation[] }> {
  const system =
    `You are a helpful assistant answering a person in the market with location code ${market.location_code} ` +
    `(language ${market.language_code}). Answer as you normally would, searching the web if you would. ` +
    `End with the URLs you used, one per line.`;
  const text = (await complete(env, system, prompt, { research: true, maxTokens: 1200, timeoutMs: 60_000 })).trim();
  if (!text) throw new Error("The model returned no answer");
  const urls = [...text.matchAll(/https?:\/\/[^\s)\]>"']+/g)].map((m) => ({ url: m[0].replace(/[.,;]+$/, "") }));
  return { text, citations: cleanCitations(urls) };
}
