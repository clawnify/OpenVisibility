export type EngineId = "chatgpt" | "gemini" | "google_ai_mode" | "web";
export type PromptKind = "category" | "buyer" | "branded";

export interface BrandScore { name: string; mentioned: number; recommended: number; first: number; share: number }
export interface Scoreboard { answers: number; ownCited: number; brands: BrandScore[] }

export interface RunRow {
  id: string;
  status: "collecting" | "scoring" | "done" | "failed";
  engines: EngineId[];
  brand: string;
  started_at: string;
  finished_at: string | null;
  error: string | null;
}

export interface Report {
  run: RunRow & { engines: string };
  brand: string;
  overall: Scoreboard;
  byEngine: { engine: EngineId; label: string; surface: "app" | "api"; board: Scoreboard }[];
  byKind: { kind: "category" | "buyer"; board: Scoreboard }[];
  lost: { prompt_id: string; text: string; kind: string; instead: { name: string; engines: number }[]; engines: string[] }[];
  open: { prompt_id: string; text: string; kind: string }[];
  sources: { domain: string; answers: number; against: number; example: string }[];
  untracked: { name: string; answers: number }[];
  failed: number;
}

export interface TrendPoint { run_id: string; started_at: string; answers: number; mentioned: number; recommended: number }

export interface Overview {
  setup: { brand: string; domain: string; prompts: number; competitors: number; dataforseo: boolean; engines: EngineId[] };
  active: (RunRow & { progress: Record<string, number> | null }) | null;
  report: Report | null;
  trend: TrendPoint[];
  next_run_at: string | null;
}

export interface Prompt { id: string; text: string; kind: PromptKind; active: boolean; created_at: string }

export interface Answer {
  id: string;
  run_id: string;
  prompt_id: string;
  prompt: string;
  kind: PromptKind;
  engine: EngineId;
  engine_label: string;
  surface: "app" | "api";
  status: "pending" | "posted" | "done" | "failed";
  text: string | null;
  citations: { url: string; domain: string; title?: string }[];
  error: string | null;
  mentions: string[];
  recommended: string[];
  others: string[];
  own_cited: boolean;
  collected_at: string | null;
}

export interface Competitor { id: string; name: string; domain: string; aliases: string[] }
export interface EngineInfo { id: EngineId; label: string; surface: "app" | "api"; needs: "dataforseo" | null }

export interface SettingsData {
  settings: {
    brand: string; domain: string; aliases: string[]; description: string; location_code: number; language_code: string;
    engines: EngineId[]; cadence: "weekly" | "off"; next_run_at: string | null; agent_id: string | null;
  };
  competitors: Competitor[];
  engines: EngineInfo[];
  skipped: EngineId[];
  dataforseo: boolean;
}

export interface Handoff { id: string; title: string; detail: string; status: "sent" | "done" | "failed"; result: string | null; created_at: string; updated_at: string }
