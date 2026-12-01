import { X } from "lucide-react";
import { useLoad } from "../hooks/use-load";
import type { Navigate, Route } from "../hooks/use-router";
import type { Answer, RunRow } from "../types";
import { Button } from "../components/ui/button";
import { EmptyState, KIND_LABEL, PageBody, PageHeader, Pill, when } from "../components/shared";

type AnswersRoute = Extract<Route, { name: "answers" }>;

function link(r: AnswersRoute, change: Partial<AnswersRoute>): string {
  const q = new URLSearchParams();
  const next = { ...r, ...change };
  for (const k of ["run", "prompt", "engine", "answer"] as const) if (next[k]) q.set(k, next[k]!);
  return `/answers${q.toString() ? `?${q}` : ""}`;
}

function AnswerDetail({ a, onClose }: { a: Answer; onClose: () => void }) {
  return (
    <aside className="flex w-full min-w-0 flex-col border-l border-border md:w-[34rem]">
      <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <div className="text-sm font-medium">{a.prompt}</div>
          <div className="text-[0.8125rem] text-muted-foreground">{a.engine_label} · {when(a.collected_at)}</div>
        </div>
        <Button size="icon" variant="ghost" aria-label="Close" onClick={onClose}><X /></Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
        {a.surface === "api" && <p className="text-[0.8125rem] text-warning">An API answer from a model with web search, not what a person sees in a consumer app.</p>}
        <div className="flex flex-wrap gap-1.5 text-[0.8125rem]">
          <span className="text-muted-foreground">Recommended:</span>
          {a.recommended.length ? a.recommended.map((r) => <Pill key={r} tone="success">{r}</Pill>) : <span>no tracked brand</span>}
        </div>
        {a.others.length > 0 && (
          <div className="flex flex-wrap gap-1.5 text-[0.8125rem]">
            <span className="text-muted-foreground">Also recommended:</span>
            {a.others.map((r) => <Pill key={r} tone="slate">{r}</Pill>)}
          </div>
        )}
        {a.status === "failed" ? (
          <p className="text-sm text-destructive">{a.error}</p>
        ) : a.text ? (
          // Shown as plain text, word for word: an answer is data, never rendered as markup.
          <div className="whitespace-pre-wrap break-words text-sm leading-relaxed">{a.text}</div>
        ) : (
          <p className="text-sm text-muted-foreground">Not collected yet.</p>
        )}
        {a.citations.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <div className="text-sm font-medium">Sources cited</div>
            <ol className="flex list-decimal flex-col gap-1 pl-5 text-[0.8125rem]">
              {a.citations.map((c) => (
                <li key={c.url} className="break-all">
                  <a href={c.url} target="_blank" rel="noreferrer noopener" className="text-primary hover:underline">{c.title || c.domain}</a>
                  <span className="text-muted-foreground"> · {c.domain}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </aside>
  );
}

export function AnswersPage({ route, navigate }: { route: AnswersRoute; navigate: Navigate }) {
  const runs = useLoad<{ runs: RunRow[] }>("/api/runs");
  const runId = route.run ?? runs.data?.runs[0]?.id;
  const q = new URLSearchParams();
  if (route.engine) q.set("engine", route.engine);
  if (route.prompt) q.set("prompt", route.prompt);
  const answers = useLoad<{ answers: Answer[] }>(runId ? `/api/runs/${runId}/answers${q.toString() ? `?${q}` : ""}` : null);
  const list = answers.data?.answers ?? [];
  const open = list.find((a) => a.id === route.answer);
  const run = runs.data?.runs.find((r) => r.id === runId);

  return (
    <>
      <PageHeader title="Answers" meta={run ? `${when(run.started_at)} · ${list.length} answers` : undefined}>
        {runs.data && runs.data.runs.length > 0 && (
          <select aria-label="Run" value={runId} onChange={(e) => navigate(link({ name: "answers" }, { run: e.target.value }))} className="h-7 rounded-[0.5rem] border border-input bg-card px-2 text-sm">
            {runs.data.runs.map((r) => <option key={r.id} value={r.id}>{when(r.started_at)} · {r.status}</option>)}
          </select>
        )}
        {run && (
          <select aria-label="Engine" value={route.engine ?? ""} onChange={(e) => navigate(link(route, { engine: e.target.value || undefined, answer: undefined }))} className="h-7 rounded-[0.5rem] border border-input bg-card px-2 text-sm">
            <option value="">All engines</option>
            {run.engines.map((e) => <option key={e} value={e}>{e}</option>)}
          </select>
        )}
        {route.prompt && <Button variant="ghost" onClick={() => navigate(link(route, { prompt: undefined, answer: undefined }))}>All questions</Button>}
      </PageHeader>
      <div className="flex min-h-0 flex-1">
        {!runId ? (
          <EmptyState title="No runs yet." />
        ) : (
          <PageBody className="gap-0 px-0 py-0 md:px-0">
            <ul className="divide-y divide-border">
              {list.map((a) => (
                <li key={a.id}>
                  <button
                    className={`flex w-full flex-col gap-1 px-4 py-2.5 text-left text-sm hover:bg-accent/40 md:px-6 ${a.id === route.answer ? "bg-accent/60" : ""}`}
                    onClick={() => navigate(link(route, { run: runId, answer: a.id }))}
                  >
                    <span className="flex items-center gap-2">
                      <span className="flex-1">{a.prompt}</span>
                      <span className="shrink-0 text-[0.8125rem] text-muted-foreground">{a.engine_label}</span>
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5 text-[0.75rem] text-muted-foreground">
                      {KIND_LABEL[a.kind]}
                      {a.status === "failed" && <Pill tone="danger">Not collected</Pill>}
                      {(a.status === "pending" || a.status === "posted") && <Pill tone="slate">Waiting</Pill>}
                      {a.recommended.map((r) => <Pill key={r} tone="success">{r}</Pill>)}
                      {a.own_cited && <Pill tone="info">Your site cited</Pill>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </PageBody>
        )}
        {open && <AnswerDetail a={open} onClose={() => navigate(link(route, { answer: undefined }))} />}
      </div>
    </>
  );
}
