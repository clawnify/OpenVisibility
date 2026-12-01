// A run asks every active prompt on every chosen engine, collects the answers,
// scores them, and books the next run. It moves forward one step per queue
// delivery (about once a minute), so no single request does long work:
// DataForSEO answers take minutes to arrive and are fetched on later steps.

import type { ConnectionsEnv } from "@clawnify/connections";
import type { QueueEnv } from "@clawnify/queue";
import { readRecommendations } from "./ai.js";
import { ENGINES, askWeb, dataforseoConnected, fetchTask, postTasks, type EngineId } from "./engines.js";
import { ModelError, type AiEnv } from "./model.js";
import { citesDomain, knownBrands, mentionsIn } from "./score.js";
import {
  activeRun, get, getSettings, listPrompts, newId, nowIso, parseCitations, query, run, trackedBrands,
  type AnswerRow, type RunRow, type Settings,
} from "./store.js";

export type RunEnv = ConnectionsEnv & QueueEnv & AiEnv;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** DataForSEO's standard queue answers within 45 minutes; past two hours a task is given up on. */
const TASK_TIMEOUT = 2 * 60 * MINUTE;
/** Per step, to stay well inside one request's time and subrequest budget. */
const FETCH_PER_STEP = 40;
const WEB_PER_STEP = 3;
const SCORE_PER_STEP = 8;
/** After running out of credits, wait this long before trying to score again. */
const CREDITS_RETRY = 60 * MINUTE;

const isCollector = (e: EngineId): e is Exclude<EngineId, "web"> => e !== "web";

/** The engines a run will use: the chosen ones the workspace can reach. */
export async function usableEngines(env: ConnectionsEnv, s: Settings): Promise<{ engines: EngineId[]; skipped: EngineId[] }> {
  const dfs = s.engines.some((e) => ENGINES[e].needs === "dataforseo") ? await dataforseoConnected(env).catch(() => false) : false;
  const engines = s.engines.filter((e) => ENGINES[e].needs !== "dataforseo" || dfs);
  return { engines, skipped: s.engines.filter((e) => !engines.includes(e)) };
}

/** Starts a run: one answer row per active prompt and engine. */
export async function startRun(env: RunEnv): Promise<RunRow> {
  if (await activeRun()) throw new Error("A run is already in progress");
  const s = await getSettings();
  if (!s.brand.trim()) throw new Error("Add your brand in Settings first");
  const prompts = (await listPrompts()).filter((p) => p.active);
  if (!prompts.length) throw new Error("Add at least one prompt first");
  const { engines } = await usableEngines(env, s);
  if (!engines.length) throw new Error("None of the chosen engines can run: connect DataForSEO, or add the built-in engine in Settings");
  const id = newId();
  await run("INSERT INTO runs (id, status, engines, brand) VALUES (?, 'collecting', ?, ?)", [id, JSON.stringify(engines), s.brand]);
  for (const engine of engines) {
    for (const p of prompts) {
      await run("INSERT INTO answers (id, run_id, prompt_id, prompt_text, prompt_kind, engine) VALUES (?, ?, ?, ?, ?, ?)", [newId(), id, p.id, p.text, p.kind, engine]);
    }
  }
  return (await get<RunRow>("SELECT * FROM runs WHERE id = ?", [id]))!;
}

async function failAnswer(id: string, error: string): Promise<void> {
  await run("UPDATE answers SET status = 'failed', error = ?, collected_at = ? WHERE id = ?", [error.slice(0, 500), nowIso(), id]);
}

async function saveAnswer(id: string, text: string, citations: unknown): Promise<void> {
  await run("UPDATE answers SET status = 'done', text = ?, citations = ?, error = NULL, collected_at = ? WHERE id = ?", [text, JSON.stringify(citations), nowIso(), id]);
}

/** One collecting step: post what is new, fetch what is ready, ask the built-in engine a few. */
async function collect(env: RunEnv, r: RunRow, s: Settings): Promise<void> {
  const market = { location_code: s.location_code, language_code: s.language_code };
  const engines = JSON.parse(r.engines) as EngineId[];

  for (const engine of engines.filter(isCollector)) {
    const pending = await query<AnswerRow>("SELECT * FROM answers WHERE run_id = ? AND engine = ? AND status = 'pending' LIMIT 100", [r.id, engine]);
    if (!pending.length) continue;
    try {
      const posted = await postTasks(env, engine, pending.map((a) => ({ tag: a.id, prompt: a.prompt_text })), market);
      for (const a of pending) {
        const p = posted.get(a.id);
        if (p?.taskId) await run("UPDATE answers SET status = 'posted', task_id = ?, posted_at = ? WHERE id = ?", [p.taskId, nowIso(), a.id]);
        else await failAnswer(a.id, p?.error ?? "DataForSEO did not accept this question");
      }
    } catch (err) {
      for (const a of pending) await failAnswer(a.id, err instanceof Error ? err.message : String(err));
    }
  }

  const due = new Date(Date.now() - MINUTE).toISOString();
  const posted = await query<AnswerRow>("SELECT * FROM answers WHERE run_id = ? AND status = 'posted' AND posted_at <= ? ORDER BY posted_at LIMIT ?", [r.id, due, FETCH_PER_STEP]);
  await Promise.all(posted.map(async (a) => {
    if (!isCollector(a.engine) || !a.task_id) return failAnswer(a.id, "No task to fetch");
    try {
      const got = await fetchTask(env, a.engine, a.task_id);
      if (got.state === "done") await saveAnswer(a.id, got.text, got.citations);
      else if (got.state === "failed") await failAnswer(a.id, got.error);
      else if (Date.now() - Date.parse(a.posted_at ?? "") > TASK_TIMEOUT) await failAnswer(a.id, "The engine did not answer within two hours");
    } catch (err) {
      // A network error is retried on the next step, until the task times out.
      if (Date.now() - Date.parse(a.posted_at ?? "") > TASK_TIMEOUT) await failAnswer(a.id, err instanceof Error ? err.message : String(err));
    }
  }));

  if (engines.includes("web")) {
    const web = await query<AnswerRow>("SELECT * FROM answers WHERE run_id = ? AND engine = 'web' AND status = 'pending' LIMIT ?", [r.id, WEB_PER_STEP]);
    await Promise.all(web.map(async (a) => {
      try {
        const got = await askWeb(env, a.prompt_text, market);
        await saveAnswer(a.id, got.text, got.citations);
      } catch (err) {
        if (err instanceof ModelError && err.outOfCredits) throw err;
        await failAnswer(a.id, err instanceof Error ? err.message : String(err));
      }
    }));
  }

  const left = await get<{ n: number }>("SELECT COUNT(*) AS n FROM answers WHERE run_id = ? AND status IN ('pending', 'posted')", [r.id]);
  if (!left?.n) await run("UPDATE runs SET status = 'scoring' WHERE id = ?", [r.id]);
}

/** One scoring step: names found in the text, then a model reads which are recommended. */
async function score(env: RunEnv, r: RunRow, s: Settings): Promise<void> {
  const brands = await trackedBrands(s);
  const names = brands.map((b) => b.name);
  const batch = await query<AnswerRow>("SELECT * FROM answers WHERE run_id = ? AND status = 'done' AND scored = 0 LIMIT ?", [r.id, SCORE_PER_STEP]);
  await Promise.all(batch.map(async (a) => {
    const text = a.text ?? "";
    const mentions = mentionsIn(text, brands);
    const ownCited = citesDomain(parseCitations(a.citations), s.domain) ? 1 : 0;
    let recommended: string[] = [];
    let others: string[] = [];
    // A branded question names the brand on purpose: it is a fact check, not a recommendation.
    if (a.prompt_kind !== "branded") {
      const reading = await readRecommendations(env, a.prompt_text, text, names);
      recommended = knownBrands(reading.recommended, brands);
      others = reading.others.filter((o) => !knownBrands([o], brands).length);
    }
    await run("UPDATE answers SET scored = 1, mentions = ?, recommended = ?, others = ?, own_cited = ? WHERE id = ?", [
      JSON.stringify(mentions), JSON.stringify(recommended), JSON.stringify(others), ownCited, a.id,
    ]);
  }));
  const left = await get<{ n: number }>("SELECT COUNT(*) AS n FROM answers WHERE run_id = ? AND status = 'done' AND scored = 0", [r.id]);
  if (!left?.n) {
    const done = await get<{ n: number }>("SELECT COUNT(*) AS n FROM answers WHERE run_id = ? AND status = 'done'", [r.id]);
    await run("UPDATE runs SET status = ?, finished_at = ?, error = ? WHERE id = ?", [
      done?.n ? "done" : "failed", nowIso(), done?.n ? null : "No engine returned an answer", r.id,
    ]);
  }
}

export interface StepResult {
  run: RunRow | null;
  /** When the next step should run, or null for none. */
  next: Date | null;
}

/** When the next scheduled run starts, from the last one. */
async function nextScheduled(s: Settings): Promise<Date | null> {
  if (s.cadence !== "weekly") return null;
  const last = await get<{ started_at: string }>("SELECT started_at FROM runs ORDER BY started_at DESC LIMIT 1");
  if (!last) return null; // the first run is started by a person, once prompts exist
  return new Date(Date.parse(last.started_at) + 7 * DAY);
}

/** One step: start a due run, or move the active one forward. Returns when to step again. */
export async function step(env: RunEnv, opts: { now?: Date } = {}): Promise<StepResult> {
  const now = opts.now ?? new Date();
  const s = await getSettings();
  let r = await activeRun();
  if (!r) {
    const due = await nextScheduled(s);
    if (!due || due.getTime() > now.getTime()) return { run: null, next: due };
    try {
      r = await startRun(env);
    } catch {
      return { run: null, next: new Date(now.getTime() + DAY) };
    }
  }
  try {
    if (r.status === "collecting") await collect(env, r, s);
    else await score(env, r, s);
    if (r.error) await run("UPDATE runs SET error = NULL WHERE id = ?", [r.id]);
  } catch (err) {
    if (err instanceof ModelError && err.outOfCredits) {
      await run("UPDATE runs SET error = ? WHERE id = ?", ["Paused: the workspace is out of Clawnify credits. It carries on once credits are added.", r.id]);
      return { run: r, next: new Date(now.getTime() + CREDITS_RETRY) };
    }
    await run("UPDATE runs SET error = ? WHERE id = ?", [(err instanceof Error ? err.message : String(err)).slice(0, 500), r.id]);
  }
  const fresh = (await get<RunRow>("SELECT * FROM runs WHERE id = ?", [r.id]))!;
  if (fresh.status === "collecting" || fresh.status === "scoring") return { run: fresh, next: new Date(now.getTime() + MINUTE) };
  return { run: fresh, next: await nextScheduled(s) };
}

// ── Booking the next step on the platform queue ────────────────────

/** The earliest bookable minute: never the current one. */
export function bookableAt(runAt: Date, now = new Date()): Date {
  const next = Math.floor(now.getTime() / MINUTE) * MINUTE + MINUTE;
  return runAt.getTime() < next ? new Date(next) : runAt;
}

/** Books the next step, replacing whatever was booked. */
export async function book(env: QueueEnv, origin: string, when: Date | null, now = new Date()): Promise<void> {
  const s = await getSettings();
  const { enqueueJob, cancelJob } = await import("@clawnify/queue");
  if (!when) {
    if (s.job_id) await cancelJob(env, s.job_id).catch(() => undefined);
    await run("UPDATE settings SET job_id = NULL, next_run_at = NULL WHERE id = 1");
    return;
  }
  const runAt = bookableAt(when, now);
  if (s.next_run_at && Date.parse(s.next_run_at) === runAt.getTime() && s.job_id) return;
  try {
    if (s.job_id) await cancelJob(env, s.job_id).catch(() => undefined);
    const job = await enqueueJob(env, {
      targetUrl: `${origin}/api/run`,
      payload: {},
      runAt,
      idempotencyKey: `visibility-${new URL(origin).host}-${runAt.toISOString().slice(0, 16)}`,
      maxAttempts: 3,
    });
    await run("UPDATE settings SET job_id = ?, next_run_at = ? WHERE id = 1", [job.id, runAt.toISOString()]);
  } catch {
    // No queue here (local development): the next page load books it again.
  }
}

/** One step, then the next one booked. */
export async function stepAndBook(env: RunEnv, origin: string): Promise<StepResult> {
  const result = await step(env);
  await book(env, origin, result.next);
  return result;
}

/** Books a step when one is due and nothing is booked, or the booking is long overdue. */
export async function ensureBooked(env: RunEnv, origin: string, now = new Date()): Promise<void> {
  const s = await getSettings();
  const overdue = !s.next_run_at || Date.parse(s.next_run_at) < now.getTime() - 5 * MINUTE;
  if (!overdue) return;
  const active = await activeRun();
  const when = active ? now : await nextScheduled(s);
  if (when) await book(env, origin, when, now);
}
