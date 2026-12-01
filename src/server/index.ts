import { createApp, createRoute, z, caller, user } from "@clawnify/app";
import { verifyDelivery } from "@clawnify/queue";
import type { Context } from "hono";
import type { CredentialBinding } from "@clawnify/connections";
import { suggestPrompts } from "./ai.js";
import { fixInstruction, handToAgent, pinnedOffering, selfAppId, workspaceAgents } from "./agents.js";
import { ENGINES, dataforseoConnected, isEngine } from "./engines.js";
import { ModelError } from "./model.js";
import { buildReport, trend } from "./report.js";
import { book, ensureBooked, startRun, stepAndBook, usableEngines } from "./runs.js";
import { bareDomain } from "./score.js";
import {
  activeRun, get, getSettings, isKind, latestDoneRun, listCompetitors, listPrompts, newId, nowIso, parseCitations, parseList, query, run,
  type AnswerRow, type RunRow,
} from "./store.js";

// In production Clawnify injects the CREDENTIALS broker binding (DataForSEO),
// CLAWNIFY_ORG_ID and the org token (CLAWNIFY_TOKEN: the platform queue, the
// model endpoint, Company Knowledge and the workspace's agents). The URLs are
// only set off-platform, to point them at a local stand-in.
type Env = {
  Bindings: {
    DB: D1Database;
    CREDENTIALS?: CredentialBinding;
    CLAWNIFY_ORG_ID?: string;
    CLAWNIFY_TOKEN?: string;
    CLAWNIFY_API_URL?: string;
    CLAWNIFY_QUEUE_URL?: string;
    CLAWNIFY_SERVICES_URL?: string;
  };
};
type C = Context<Env>;

const app = createApp<Env>({
  title: "OpenVisibility",
  version: "1.0.0",
  description:
    "How often ChatGPT, Gemini and Google AI Mode name and recommend your brand: the questions buyers ask, every answer word for word, the competitors recommended instead, the sources AI cites, and fixes handed to your agent.",
});

// ── Who may do what ────────────────────────────────────────────────

/** People and agents may read and edit; agents may also hand in fixes. */
const mayWrite = (c: C) => ["user", "api", "agent"].includes(caller(c) ?? "");
const who = (c: C) => user(c)?.email ?? user(c)?.id ?? caller(c) ?? null;
const originOf = (c: C) => new URL(c.req.url).origin;
const READ_ONLY = { error: "Sign in to change this." };

const fail = (c: C, err: unknown, status: 400 | 404 | 409 | 500 = 500) => c.json({ error: err instanceof Error ? err.message : String(err) }, status);
const bodyOf = (c: C) => c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
const str = (v: unknown, max = 2000) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
const names = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim().slice(0, 100)).slice(0, 20) : undefined);

const ErrorSchema = z.object({ error: z.string() }).openapi("Error");
const json = <T extends z.ZodTypeAny>(schema: T, description: string) => ({ content: { "application/json": { schema } }, description });

// ── Overview ───────────────────────────────────────────────────────

app.get("/api/overview", async (c) => {
  try {
    const s = await getSettings();
    const [prompts, competitors, active, done, dfs] = await Promise.all([
      listPrompts(),
      listCompetitors(),
      activeRun(),
      latestDoneRun(),
      dataforseoConnected(c.env).catch(() => false),
    ]);
    await ensureBooked(c.env, originOf(c)).catch(() => undefined);
    let progress = null;
    if (active) {
      const counts = await query<{ status: string; n: number }>("SELECT status, COUNT(*) AS n FROM answers WHERE run_id = ? GROUP BY status", [active.id]);
      const scored = await get<{ n: number }>("SELECT COUNT(*) AS n FROM answers WHERE run_id = ? AND scored = 1", [active.id]);
      progress = { ...Object.fromEntries(counts.map((r) => [r.status, r.n])), scored: scored?.n ?? 0 };
    }
    return c.json({
      setup: { brand: s.brand, domain: s.domain, prompts: prompts.filter((p) => p.active).length, competitors: competitors.length, dataforseo: dfs, engines: s.engines },
      active: active ? { ...active, engines: parseList(active.engines), progress } : null,
      report: done ? await buildReport(done) : null,
      trend: await trend(),
      next_run_at: s.cadence === "weekly" ? s.next_run_at : null,
    });
  } catch (err) {
    return fail(c, err);
  }
});

// ── Runs ───────────────────────────────────────────────────────────

app.get("/api/runs", async (c) => {
  const runs = await query<RunRow>("SELECT * FROM runs ORDER BY started_at DESC LIMIT 50");
  return c.json({ runs: runs.map((r) => ({ ...r, engines: parseList(r.engines) })) });
});

app.get("/api/runs/:id", async (c) => {
  const r = await get<RunRow>("SELECT * FROM runs WHERE id = ?", [c.req.param("id")]);
  if (!r) return c.json({ error: "No such run" }, 404);
  if (r.status !== "done") return c.json({ run: { ...r, engines: parseList(r.engines) }, report: null });
  return c.json({ run: { ...r, engines: parseList(r.engines) }, report: await buildReport(r) });
});

// Start a run now. Nothing else starts one except the weekly schedule.
app.post("/api/runs", async (c) => {
  if (!mayWrite(c)) return c.json(READ_ONLY, 403);
  try {
    const r = await startRun(c.env);
    await book(c.env, originOf(c), new Date());
    return c.json({ run: { ...r, engines: parseList(r.engines) } }, 201);
  } catch (err) {
    return fail(c, err, 409);
  }
});

// Stop a run in progress: what was collected stays, the rest is dropped.
app.post("/api/runs/:id/stop", async (c) => {
  if (!mayWrite(c)) return c.json(READ_ONLY, 403);
  const id = c.req.param("id");
  await run("UPDATE answers SET status = 'failed', error = 'Run stopped' WHERE run_id = ? AND status IN ('pending', 'posted')", [id]);
  await run("UPDATE runs SET status = 'scoring' WHERE id = ? AND status = 'collecting'", [id]);
  return c.json({ ok: true });
});

// The platform queue's target: a signed delivery on a declared public route.
app.post("/api/run", async (c) => {
  const raw = await c.req.text();
  const signed = await verifyDelivery(raw, {
    signature: c.req.header("X-Queue-Signature") ?? null,
    timestamp: c.req.header("X-Queue-Timestamp") ?? null,
    keyId: c.req.header("X-Queue-Key-Id") ?? null,
  }).catch(() => false);
  if (!signed && !mayWrite(c)) return c.json({ error: "Sign in to run it." }, 403);
  try {
    const result = await stepAndBook(c.env, originOf(c));
    return c.json({ run: result.run?.id ?? null, status: result.run?.status ?? null, next: result.next?.toISOString() ?? null }, 200);
  } catch (err) {
    return fail(c, err);
  }
});

// ── Answers ────────────────────────────────────────────────────────

const answerView = (a: AnswerRow) => ({
  id: a.id,
  run_id: a.run_id,
  prompt_id: a.prompt_id,
  prompt: a.prompt_text,
  kind: a.prompt_kind,
  engine: a.engine,
  engine_label: ENGINES[a.engine]?.label ?? a.engine,
  surface: ENGINES[a.engine]?.surface ?? "api",
  status: a.status,
  text: a.text,
  citations: parseCitations(a.citations),
  error: a.error,
  mentions: parseList(a.mentions),
  recommended: parseList(a.recommended),
  others: parseList(a.others),
  own_cited: !!a.own_cited,
  collected_at: a.collected_at,
});

app.get("/api/runs/:id/answers", async (c) => {
  const where = ["run_id = ?"];
  const params: unknown[] = [c.req.param("id")];
  const engine = c.req.query("engine");
  const prompt = c.req.query("prompt");
  if (engine) (where.push("engine = ?"), params.push(engine));
  if (prompt) (where.push("prompt_id = ?"), params.push(prompt));
  const rows = await query<AnswerRow>(`SELECT * FROM answers WHERE ${where.join(" AND ")} ORDER BY prompt_kind, prompt_text, engine LIMIT 500`, params);
  return c.json({ answers: rows.map(answerView) });
});

app.get("/api/answers/:id", async (c) => {
  const a = await get<AnswerRow>("SELECT * FROM answers WHERE id = ?", [c.req.param("id")]);
  return a ? c.json({ answer: answerView(a) }) : c.json({ error: "No such answer" }, 404);
});

// ── Prompts ────────────────────────────────────────────────────────

const PromptSchema = z.object({
  id: z.string(),
  text: z.string(),
  kind: z.enum(["category", "buyer", "branded"]).openapi({ description: "category: the category's own words. buyer: the problem in the buyer's words, no product jargon. branded: names the brand; a fact check, never scored" }),
  active: z.boolean(),
  created_at: z.string(),
}).openapi("Prompt");

app.openapi(
  createRoute({ method: "get", path: "/api/prompts", summary: "The questions asked on every run", responses: { 200: json(z.object({ prompts: z.array(PromptSchema) }), "Prompts") } }),
  async (c) => c.json({ prompts: await listPrompts() }, 200),
);

const PromptInput = z.object({
  text: z.string().min(3).max(500),
  kind: z.enum(["category", "buyer", "branded"]).optional(),
});

app.openapi(
  createRoute({
    method: "post",
    path: "/api/prompts",
    summary: "Add questions",
    request: { body: { content: { "application/json": { schema: z.object({ prompts: z.array(PromptInput).min(1).max(100) }) } } } },
    responses: { 201: json(z.object({ added: z.number().int() }), "Added"), 403: json(ErrorSchema, "Not allowed") },
  }),
  async (c) => {
    if (!mayWrite(c)) return c.json(READ_ONLY, 403);
    const { prompts } = c.req.valid("json");
    const existing = new Set((await listPrompts()).map((p) => p.text.toLowerCase()));
    let added = 0;
    for (const p of prompts) {
      const text = p.text.trim();
      if (existing.has(text.toLowerCase())) continue;
      existing.add(text.toLowerCase());
      await run("INSERT INTO prompts (id, text, kind) VALUES (?, ?, ?)", [newId(), text, p.kind ?? "category"]);
      added += 1;
    }
    return c.json({ added }, 201);
  },
);

app.patch("/api/prompts/:id", async (c) => {
  if (!mayWrite(c)) return c.json(READ_ONLY, 403);
  const b = await bodyOf(c);
  const text = str(b.text, 500);
  if (text !== undefined && text.length >= 3) await run("UPDATE prompts SET text = ? WHERE id = ?", [text, c.req.param("id")]);
  if (isKind(b.kind)) await run("UPDATE prompts SET kind = ? WHERE id = ?", [b.kind, c.req.param("id")]);
  if (typeof b.active === "boolean") await run("UPDATE prompts SET active = ? WHERE id = ?", [b.active ? 1 : 0, c.req.param("id")]);
  return c.json({ ok: true });
});

app.delete("/api/prompts/:id", async (c) => {
  if (!mayWrite(c)) return c.json(READ_ONLY, 403);
  await run("DELETE FROM prompts WHERE id = ?", [c.req.param("id")]);
  return c.json({ ok: true });
});

// Suggestions only: nothing is saved until a person adds them.
app.post("/api/prompts/suggest", async (c) => {
  if (!mayWrite(c)) return c.json(READ_ONLY, 403);
  try {
    const s = await getSettings();
    if (!s.brand) return c.json({ error: "Add your brand in Settings first" }, 409);
    const sells = s.description || (await pinnedOffering(c.env));
    const suggestions = await suggestPrompts(c.env, {
      brand: s.brand,
      sells,
      competitors: (await listCompetitors()).map((x) => x.name),
      market: `location code ${s.location_code}, language ${s.language_code}`,
      existing: (await listPrompts()).map((p) => p.text),
    });
    return c.json({ suggestions });
  } catch (err) {
    return fail(c, err, err instanceof ModelError ? 409 : 500);
  }
});

// ── Settings and competitors ───────────────────────────────────────

app.get("/api/settings", async (c) => {
  const s = await getSettings();
  const usable = await usableEngines(c.env, s).catch(() => ({ engines: [], skipped: s.engines }));
  return c.json({
    settings: { ...s, job_id: undefined },
    competitors: await listCompetitors(),
    engines: Object.values(ENGINES),
    skipped: usable.skipped,
    dataforseo: await dataforseoConnected(c.env).catch(() => false),
  });
});

app.patch("/api/settings", async (c) => {
  if (!mayWrite(c)) return c.json(READ_ONLY, 403);
  const b = await bodyOf(c);
  const sets: string[] = [];
  const params: unknown[] = [];
  const set = (col: string, v: unknown) => (sets.push(`${col} = ?`), params.push(v));
  const brand = str(b.brand, 100);
  if (brand !== undefined) set("brand", brand);
  if (typeof b.domain === "string") set("domain", bareDomain(b.domain));
  const aliases = names(b.aliases);
  if (aliases) set("aliases", JSON.stringify(aliases));
  const description = str(b.description, 2000);
  if (description !== undefined) set("description", description);
  if (Number.isInteger(b.location_code)) set("location_code", b.location_code);
  const lang = str(b.language_code, 10);
  if (lang) set("language_code", lang);
  if (Array.isArray(b.engines)) {
    const engines = b.engines.filter(isEngine);
    if (!engines.length) return c.json({ error: "Choose at least one engine" }, 400);
    set("engines", JSON.stringify([...new Set(engines)]));
  }
  if (b.cadence === "weekly" || b.cadence === "off") set("cadence", b.cadence);
  if (b.agent_id === null || typeof b.agent_id === "string") set("agent_id", b.agent_id || null);
  if (sets.length) {
    await getSettings(); // creates the row on a fresh install, so the update has something to change
    await run(`UPDATE settings SET ${sets.join(", ")} WHERE id = 1`, params);
  }
  if (b.cadence !== undefined) {
    const s = await getSettings();
    if (s.cadence === "off" && !(await activeRun())) await book(c.env, originOf(c), null).catch(() => undefined);
    else await ensureBooked(c.env, originOf(c)).catch(() => undefined);
  }
  return c.json({ ok: true });
});

const CompetitorInput = z.object({
  name: z.string().min(1).max(100),
  domain: z.string().max(200).optional(),
  aliases: z.array(z.string().max(100)).max(20).optional(),
});

app.openapi(
  createRoute({
    method: "post",
    path: "/api/competitors",
    summary: "Track a competitor",
    request: { body: { content: { "application/json": { schema: CompetitorInput } } } },
    responses: { 201: json(z.object({ id: z.string() }), "Added"), 403: json(ErrorSchema, "Not allowed"), 409: json(ErrorSchema, "Already tracked") },
  }),
  async (c) => {
    if (!mayWrite(c)) return c.json(READ_ONLY, 403);
    const b = c.req.valid("json");
    const s = await getSettings();
    const name = b.name.trim();
    const taken = [s.brand, ...(await listCompetitors()).map((x) => x.name)].some((n) => n.toLowerCase() === name.toLowerCase());
    if (taken) return c.json({ error: `${name} is already tracked` }, 409);
    const id = newId();
    await run("INSERT INTO competitors (id, name, domain, aliases) VALUES (?, ?, ?, ?)", [id, name, bareDomain(b.domain ?? ""), JSON.stringify(b.aliases ?? [])]);
    return c.json({ id }, 201);
  },
);

app.patch("/api/competitors/:id", async (c) => {
  if (!mayWrite(c)) return c.json(READ_ONLY, 403);
  const b = await bodyOf(c);
  const name = str(b.name, 100);
  if (name) await run("UPDATE competitors SET name = ? WHERE id = ?", [name, c.req.param("id")]);
  if (typeof b.domain === "string") await run("UPDATE competitors SET domain = ? WHERE id = ?", [bareDomain(b.domain), c.req.param("id")]);
  const aliases = names(b.aliases);
  if (aliases) await run("UPDATE competitors SET aliases = ? WHERE id = ?", [JSON.stringify(aliases), c.req.param("id")]);
  return c.json({ ok: true });
});

app.delete("/api/competitors/:id", async (c) => {
  if (!mayWrite(c)) return c.json(READ_ONLY, 403);
  await run("DELETE FROM competitors WHERE id = ?", [c.req.param("id")]);
  return c.json({ ok: true });
});

app.get("/api/agents", async (c) => {
  try {
    return c.json({ agents: await workspaceAgents(c.env) });
  } catch (err) {
    return c.json({ agents: [], error: err instanceof Error ? err.message : String(err) });
  }
});

// ── Fixes handed to the agent ──────────────────────────────────────

const HandoffSchema = z.object({
  id: z.string(),
  title: z.string(),
  detail: z.string().openapi({ description: "The finding, the questions and answers behind it, and the sources cited" }),
  status: z.enum(["sent", "done", "failed"]),
  result: z.string().nullable().openapi({ description: "The agent's draft, once handed in" }),
  created_at: z.string(),
  updated_at: z.string(),
}).openapi("Handoff");

interface HandoffRow {
  id: string; title: string; detail: string; status: "sent" | "done" | "failed"; task_id: string | null; agent_id: string | null;
  result: string | null; created_by: string | null; created_at: string; updated_at: string;
}
const handoffView = (h: HandoffRow) => ({ id: h.id, title: h.title, detail: h.detail, status: h.status, result: h.result, created_at: h.created_at, updated_at: h.updated_at });

app.get("/api/handoffs", async (c) => {
  const rows = await query<HandoffRow>("SELECT * FROM handoffs ORDER BY created_at DESC LIMIT 100");
  return c.json({ handoffs: rows.map(handoffView) });
});

app.openapi(
  createRoute({
    method: "get",
    path: "/api/handoffs/{id}",
    summary: "A finding handed to the agent, with everything needed to draft its fix",
    request: { params: z.object({ id: z.string() }) },
    responses: { 200: json(z.object({ handoff: HandoffSchema }), "The finding"), 404: json(ErrorSchema, "Not found") },
  }),
  async (c) => {
    const h = await get<HandoffRow>("SELECT * FROM handoffs WHERE id = ?", [c.req.valid("param").id]);
    return h ? c.json({ handoff: handoffView(h) }, 200) : c.json({ error: "No such hand-off" }, 404);
  },
);

app.openapi(
  createRoute({
    method: "patch",
    path: "/api/handoffs/{id}",
    summary: "Hand in the drafted fix",
    request: {
      params: z.object({ id: z.string() }),
      body: { content: { "application/json": { schema: z.object({ status: z.enum(["done", "failed"]), result: z.string().max(50_000) }) } } },
    },
    responses: { 200: json(z.object({ ok: z.boolean() }), "Saved"), 403: json(ErrorSchema, "Not allowed"), 404: json(ErrorSchema, "Not found") },
  }),
  async (c) => {
    if (!mayWrite(c)) return c.json(READ_ONLY, 403);
    const { id } = c.req.valid("param");
    const { status, result } = c.req.valid("json");
    const r = await run("UPDATE handoffs SET status = ?, result = ?, updated_at = ? WHERE id = ?", [status, result, nowIso(), id]);
    return r.changes ? c.json({ ok: true }, 200) : c.json({ error: "No such hand-off" }, 404);
  },
);

/** The finding's full text: the agent reads it with GET /api/handoffs/{id}. */
async function findingDetail(kind: string, ref: string, runId: string): Promise<{ title: string; detail: string } | null> {
  const s = await getSettings();
  if (kind === "question") {
    const answers = await query<AnswerRow>("SELECT * FROM answers WHERE run_id = ? AND prompt_id = ? AND status = 'done'", [runId, ref]);
    if (!answers.length) return null;
    const lines = [
      `Business: ${s.brand} (${s.domain || "no domain set"}). ${s.description}`,
      `Buyer question: "${answers[0].prompt_text}"`,
      `${s.brand} was not recommended. What each AI answered:`,
      ...answers.map((a) => {
        const rec = parseList(a.recommended);
        const cites = parseCitations(a.citations).slice(0, 10).map((x) => `  - ${x.url}`);
        return [`\n## ${ENGINES[a.engine]?.label ?? a.engine}`, `Recommended: ${rec.join(", ") || "no tracked brand"}`, (a.text ?? "").slice(0, 4000), "Sources cited:", ...cites].join("\n");
      }),
    ];
    return { title: `Get recommended for "${answers[0].prompt_text}"`, detail: lines.join("\n") };
  }
  if (kind === "source") {
    const answers = await query<AnswerRow>("SELECT * FROM answers WHERE run_id = ? AND status = 'done' AND citations LIKE ?", [runId, `%${ref}%`]);
    const citing = answers.filter((a) => parseCitations(a.citations).some((x) => x.domain === ref));
    if (!citing.length) return null;
    const urls = [...new Set(citing.flatMap((a) => parseCitations(a.citations).filter((x) => x.domain === ref).map((x) => x.url)))];
    const lines = [
      `Business: ${s.brand} (${s.domain || "no domain set"}). ${s.description}`,
      `AI answers cite ${ref} in ${citing.length} answers. Pages cited:`,
      ...urls.slice(0, 20).map((u) => `- ${u}`),
      "Questions where it was cited, and who was recommended:",
      ...citing.slice(0, 20).map((a) => `- "${a.prompt_text}" (${ENGINES[a.engine]?.label ?? a.engine}): ${parseList(a.recommended).join(", ") || "no tracked brand"}`),
      `Find out whether these pages mention ${s.brand}, and draft what would get it included or corrected.`,
    ];
    return { title: `Get ${s.brand} onto ${ref}`, detail: lines.join("\n") };
  }
  return null;
}

app.post("/api/handoffs", async (c) => {
  if (!mayWrite(c)) return c.json(READ_ONLY, 403);
  const b = await bodyOf(c);
  const kind = str(b.kind, 20) ?? "";
  const ref = str(b.ref, 300) ?? "";
  const runId = str(b.run_id, 100) ?? (await latestDoneRun())?.id ?? "";
  const finding = await findingDetail(kind, ref, runId);
  if (!finding) return c.json({ error: "Nothing to hand over for that finding" }, 404);
  try {
    const s = await getSettings();
    const agents = await workspaceAgents(c.env);
    const agent = agents.find((a) => a.id === s.agent_id) ?? (agents.length === 1 ? agents[0] : null);
    if (!agent) return c.json({ error: agents.length ? "Choose which agent drafts fixes in Settings" : "This workspace has no agent to hand fixes to" }, 409);
    const id = newId();
    await run("INSERT INTO handoffs (id, title, detail, agent_id, created_by) VALUES (?, ?, ?, ?, ?)", [id, finding.title, finding.detail, agent.id, who(c)]);
    const origin = originOf(c);
    const appId = await selfAppId(c.env, origin);
    try {
      const taskId = await handToAgent(c.env, agent.id, fixInstruction({ id: appId, url: origin }, id), { handoff_id: id, app_id: appId }, `openvisibility-${id}`);
      await run("UPDATE handoffs SET task_id = ? WHERE id = ?", [taskId, id]);
    } catch (err) {
      await run("UPDATE handoffs SET status = 'failed', result = ? WHERE id = ?", [`Could not reach the agent: ${err instanceof Error ? err.message : String(err)}`, id]);
      throw err;
    }
    return c.json({ id, agent: agent.name }, 201);
  } catch (err) {
    return fail(c, err, 409);
  }
});

export default app;
