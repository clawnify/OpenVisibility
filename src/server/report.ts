// What a finished run says: the scoreboard, the questions lost, the sources
// AI leans on, and the competitors nobody was tracking. Read from the stored
// answers every time, so a new competitor or alias rescores nothing by hand.

import { ENGINES, type EngineId } from "./engines.js";
import { scoreboard, type Scoreboard } from "./score.js";
import { getSettings, parseCitations, parseList, query, type AnswerRow, type RunRow } from "./store.js";

interface Scored {
  prompt_id: string;
  prompt_text: string;
  prompt_kind: string;
  engine: EngineId;
  mentions: string[];
  recommended: string[];
  others: string[];
  own_cited: boolean;
  citations: { url: string; domain: string; title?: string }[];
}

async function scoredAnswers(runId: string): Promise<Scored[]> {
  const rows = await query<AnswerRow>("SELECT * FROM answers WHERE run_id = ? AND status = 'done' AND scored = 1", [runId]);
  return rows.map((a) => ({
    prompt_id: a.prompt_id,
    prompt_text: a.prompt_text,
    prompt_kind: a.prompt_kind,
    engine: a.engine,
    mentions: parseList(a.mentions),
    recommended: parseList(a.recommended),
    others: parseList(a.others),
    own_cited: !!a.own_cited,
    citations: parseCitations(a.citations),
  }));
}

export interface LostQuestion {
  prompt_id: string;
  text: string;
  kind: string;
  /** Competitors recommended instead, with how many engines did. */
  instead: { name: string; engines: number }[];
  engines: string[];
}

export interface SourceRow {
  domain: string;
  /** Answers citing it. */
  answers: number;
  /** Of those, answers that recommend a competitor and not you. */
  against: number;
  example: string;
}

export interface Report {
  run: RunRow;
  brand: string;
  overall: Scoreboard;
  byEngine: { engine: EngineId; label: string; surface: "app" | "api"; board: Scoreboard }[];
  byKind: { kind: "category" | "buyer"; board: Scoreboard }[];
  lost: LostQuestion[];
  /** Questions where no engine recommended any vendor: open ground. */
  open: { prompt_id: string; text: string; kind: string }[];
  sources: SourceRow[];
  untracked: { name: string; answers: number }[];
  failed: number;
}

export async function buildReport(run: RunRow): Promise<Report> {
  const s = await getSettings();
  const all = await scoredAnswers(run.id);
  const counted = all.filter((a) => a.prompt_kind !== "branded");
  const competitors = (await query<{ name: string }>("SELECT name FROM competitors ORDER BY created_at")).map((c) => c.name);
  const names = [s.brand, ...competitors].filter(Boolean);
  const engines = parseList(run.engines) as EngineId[];

  const byPrompt = new Map<string, Scored[]>();
  for (const a of counted) byPrompt.set(a.prompt_id, [...(byPrompt.get(a.prompt_id) ?? []), a]);

  const lost: LostQuestion[] = [];
  const open: Report["open"] = [];
  for (const [promptId, answers] of byPrompt) {
    const ownWins = answers.some((a) => a.recommended.includes(s.brand));
    const instead = new Map<string, number>();
    for (const a of answers) for (const r of a.recommended) if (r !== s.brand) instead.set(r, (instead.get(r) ?? 0) + 1);
    if (!ownWins && instead.size) {
      lost.push({
        prompt_id: promptId,
        text: answers[0].prompt_text,
        kind: answers[0].prompt_kind,
        instead: [...instead].map(([name, n]) => ({ name, engines: n })).sort((a, b) => b.engines - a.engines),
        engines: answers.filter((a) => a.recommended.some((r) => r !== s.brand)).map((a) => ENGINES[a.engine]?.label ?? a.engine),
      });
    }
    if (answers.every((a) => !a.recommended.length && !a.others.length)) open.push({ prompt_id: promptId, text: answers[0].prompt_text, kind: answers[0].prompt_kind });
  }
  // Questions close to buying first, then the ones lost on the most engines.
  const weight = (t: string) => (/\b(alternative|vs\.?|versus|price|pricing|cost|cheap)/i.test(t) ? 1 : 0);
  lost.sort((a, b) => weight(b.text) - weight(a.text) || b.engines.length - a.engines.length);

  const sources = new Map<string, SourceRow>();
  for (const a of counted) {
    const against = a.recommended.some((r) => r !== s.brand) && !a.recommended.includes(s.brand);
    for (const d of new Set(a.citations.map((c) => c.domain).filter(Boolean))) {
      const row = sources.get(d) ?? { domain: d, answers: 0, against: 0, example: a.citations.find((c) => c.domain === d)?.url ?? "" };
      row.answers += 1;
      if (against) row.against += 1;
      sources.set(d, row);
    }
  }

  const untracked = new Map<string, number>();
  for (const a of counted) for (const o of new Set(a.others)) untracked.set(o, (untracked.get(o) ?? 0) + 1);

  const failed = (await query<{ n: number }>("SELECT COUNT(*) AS n FROM answers WHERE run_id = ? AND status = 'failed'", [run.id]))[0]?.n ?? 0;

  return {
    run,
    brand: s.brand,
    overall: scoreboard(counted, names),
    byEngine: engines.map((engine) => ({
      engine,
      label: ENGINES[engine]?.label ?? engine,
      surface: ENGINES[engine]?.surface ?? "api",
      board: scoreboard(counted.filter((a) => a.engine === engine), names),
    })),
    byKind: (["category", "buyer"] as const).map((kind) => ({ kind, board: scoreboard(counted.filter((a) => a.prompt_kind === kind), names) })),
    lost,
    open,
    sources: [...sources.values()].sort((a, b) => b.answers - a.answers).slice(0, 50),
    untracked: [...untracked].filter(([, n]) => n >= 2).map(([name, answers]) => ({ name, answers })).sort((a, b) => b.answers - a.answers),
    failed,
  };
}

export interface TrendPoint {
  run_id: string;
  started_at: string;
  answers: number;
  mentioned: number;
  recommended: number;
}

/** The brand's numbers on every finished run, oldest first. */
export async function trend(): Promise<TrendPoint[]> {
  const rows = await query<{ run_id: string; started_at: string; brand: string; prompt_kind: string; mentions: string; recommended: string }>(
    `SELECT r.id AS run_id, r.started_at, r.brand, a.prompt_kind, a.mentions, a.recommended
       FROM runs r JOIN answers a ON a.run_id = r.id
      WHERE r.status = 'done' AND a.status = 'done' AND a.scored = 1 AND a.prompt_kind != 'branded'
      ORDER BY r.started_at`,
  );
  const points = new Map<string, TrendPoint>();
  for (const r of rows) {
    const p = points.get(r.run_id) ?? { run_id: r.run_id, started_at: r.started_at, answers: 0, mentioned: 0, recommended: 0 };
    p.answers += 1;
    if (parseList(r.mentions).includes(r.brand)) p.mentioned += 1;
    if (parseList(r.recommended).includes(r.brand)) p.recommended += 1;
    points.set(r.run_id, p);
  }
  return [...points.values()];
}
