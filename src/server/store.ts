// Reads and writes on the app's own database.

import { query, get, run } from "@clawnify/db";
import { isEngine, type EngineId } from "./engines.js";
import type { Brand, Citation } from "./score.js";

export { query, get, run };

export const newId = () => crypto.randomUUID();
export const nowIso = () => new Date().toISOString();

export function parseList(raw: unknown): string[] {
  try {
    const v = typeof raw === "string" ? JSON.parse(raw) : raw;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function parseCitations(raw: unknown): Citation[] {
  try {
    const v = typeof raw === "string" ? JSON.parse(raw) : raw;
    return Array.isArray(v) ? (v as Citation[]).filter((c) => c && typeof c.url === "string") : [];
  } catch {
    return [];
  }
}

export interface Settings {
  brand: string;
  domain: string;
  aliases: string[];
  description: string;
  location_code: number;
  language_code: string;
  engines: EngineId[];
  cadence: "weekly" | "off";
  next_run_at: string | null;
  job_id: string | null;
  agent_id: string | null;
}

interface SettingsRow extends Omit<Settings, "aliases" | "engines"> {
  aliases: string;
  engines: string;
}

export async function getSettings(): Promise<Settings> {
  let r = await get<SettingsRow>("SELECT * FROM settings WHERE id = 1");
  if (!r) {
    await run("INSERT OR IGNORE INTO settings (id) VALUES (1)");
    r = await get<SettingsRow>("SELECT * FROM settings WHERE id = 1");
  }
  if (!r) throw new Error("Settings are missing: the database schema was not applied");
  return { ...r, aliases: parseList(r.aliases), engines: parseList(r.engines).filter(isEngine) };
}

export interface Competitor {
  id: string;
  name: string;
  domain: string;
  aliases: string[];
}

export async function listCompetitors(): Promise<Competitor[]> {
  const rows = await query<Omit<Competitor, "aliases"> & { aliases: string }>("SELECT id, name, domain, aliases FROM competitors ORDER BY created_at");
  return rows.map((r) => ({ ...r, aliases: parseList(r.aliases) }));
}

/** The brand first, then every competitor: the names an answer is scored against. */
export async function trackedBrands(s?: Settings): Promise<Brand[]> {
  const settings = s ?? (await getSettings());
  const own: Brand = { name: settings.brand, domain: settings.domain, aliases: settings.aliases };
  return [own, ...(await listCompetitors())].filter((b) => b.name.trim());
}

export type PromptKind = "category" | "buyer" | "branded";
export const isKind = (v: unknown): v is PromptKind => v === "category" || v === "buyer" || v === "branded";

export interface Prompt {
  id: string;
  text: string;
  kind: PromptKind;
  active: boolean;
  created_at: string;
}

export async function listPrompts(): Promise<Prompt[]> {
  const rows = await query<Omit<Prompt, "active"> & { active: number }>("SELECT id, text, kind, active, created_at FROM prompts ORDER BY kind, created_at");
  return rows.map((r) => ({ ...r, active: !!r.active }));
}

export interface RunRow {
  id: string;
  status: "collecting" | "scoring" | "done" | "failed";
  engines: string;
  brand: string;
  started_at: string;
  finished_at: string | null;
  error: string | null;
}

export interface AnswerRow {
  id: string;
  run_id: string;
  prompt_id: string;
  prompt_text: string;
  prompt_kind: PromptKind;
  engine: EngineId;
  status: "pending" | "posted" | "done" | "failed";
  task_id: string | null;
  posted_at: string | null;
  text: string | null;
  citations: string;
  error: string | null;
  scored: number;
  mentions: string;
  recommended: string;
  others: string;
  own_cited: number;
  collected_at: string | null;
}

export const activeRun = () => get<RunRow>("SELECT * FROM runs WHERE status IN ('collecting', 'scoring') ORDER BY started_at DESC LIMIT 1");
export const latestDoneRun = () => get<RunRow>("SELECT * FROM runs WHERE status = 'done' ORDER BY started_at DESC LIMIT 1");
