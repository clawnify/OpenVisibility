import { useState } from "react";
import { Play, Square, Bot } from "lucide-react";
import { api } from "../api";
import { useApp } from "../context";
import type { Navigate } from "../hooks/use-router";
import type { Report } from "../types";
import { Button } from "../components/ui/button";
import { DataTable, EmptyState, KIND_LABEL, PageBody, PageHeader, Pill, SectionTitle, Stat, Td, pct, when } from "../components/shared";

/** Hands one finding to the workspace's agent. */
export function useHandOff(navigate: Navigate) {
  const { setError } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const handOff = async (kind: "question" | "source", ref: string, runId: string) => {
    setBusy(`${kind}:${ref}`);
    try {
      const r = await api<{ id: string }>("POST", "/api/handoffs", { kind, ref, run_id: runId });
      navigate(`/fixes?open=${r.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not hand it over");
    } finally {
      setBusy(null);
    }
  };
  return { busy, handOff };
}

function Verdict({ r }: { r: Report }) {
  const own = r.overall.brands.find((b) => b.name === r.brand);
  const top = [...r.overall.brands].filter((b) => b.name !== r.brand).sort((a, b) => b.recommended - a.recommended)[0];
  const buyer = r.byKind.find((k) => k.kind === "buyer")?.board;
  const ownBuyer = buyer?.brands.find((b) => b.name === r.brand);
  const parts = [`${r.brand} was recommended in ${own?.recommended ?? 0} of ${r.overall.answers} answers`];
  if (top && top.recommended) parts.push(`${top.name} in ${top.recommended}`);
  let line = parts.join(", and ") + ".";
  if (buyer && buyer.answers && ownBuyer) line += ` When buyers describe the problem in their own words: ${ownBuyer.recommended} of ${buyer.answers}.`;
  return <p className="max-w-3xl text-[1.0625rem] leading-relaxed">{line}</p>;
}

export function OverviewPage({ navigate }: { navigate: Navigate }) {
  const { overview, refresh, setError } = useApp();
  const [starting, setStarting] = useState(false);
  const { busy, handOff } = useHandOff(navigate);

  if (!overview) return <EmptyState title="Loading…" />;
  const { setup, active, report, trend } = overview;

  const start = async () => {
    setStarting(true);
    try {
      await api("POST", "/api/runs");
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start");
    } finally {
      setStarting(false);
    }
  };
  const stop = async () => {
    if (!active) return;
    await api("POST", `/api/runs/${active.id}/stop`).catch(() => undefined);
    await refresh();
  };

  const needsSetup = !setup.brand || !setup.prompts;
  const header = (
    <PageHeader title="Overview" meta={report ? `Last run ${when(report.run.started_at)}` : undefined}>
      {active ? (
        <Button variant="secondary" onClick={stop}><Square />Stop run</Button>
      ) : (
        <Button onClick={start} disabled={starting || needsSetup}><Play />{starting ? "Starting…" : "Run now"}</Button>
      )}
    </PageHeader>
  );

  if (needsSetup) {
    return (
      <>
        {header}
        <PageBody>
          <div className="flex max-w-xl flex-col gap-4">
            <h2 className="text-lg font-semibold">Set up tracking</h2>
            <ol className="flex flex-col gap-3 text-sm">
              <li className="flex items-center justify-between gap-3">
                <span>1. Your brand, website and competitors</span>
                {setup.brand ? <Pill tone="success">Done</Pill> : <Button variant="secondary" onClick={() => navigate("/settings")}>Open settings</Button>}
              </li>
              <li className="flex items-center justify-between gap-3">
                <span>2. The questions your buyers ask AI</span>
                {setup.prompts ? <Pill tone="success">{setup.prompts} questions</Pill> : <Button variant="secondary" onClick={() => navigate("/questions")}>Add questions</Button>}
              </li>
              <li className="flex items-center justify-between gap-3">
                <span>3. Connect DataForSEO to read ChatGPT, Gemini and Google AI Mode as buyers see them</span>
                {setup.dataforseo ? <Pill tone="success">Connected</Pill> : <Pill tone="warning">Not connected</Pill>}
              </li>
            </ol>
            {!setup.dataforseo && (
              <p className="text-[0.8125rem] text-muted-foreground">
                Without DataForSEO, choose the built-in engine in Settings: a model with web search, through the API. It is labelled as such, because API answers can differ from what people see in the apps.
              </p>
            )}
          </div>
        </PageBody>
      </>
    );
  }

  return (
    <>
      {header}
      <PageBody>
        {active && (
          <div className="flex flex-col gap-1 rounded-lg border border-border px-4 py-3 text-sm">
            <span className="font-medium">{active.status === "collecting" ? "Collecting answers" : "Reading the answers"}</span>
            <span className="tabular text-muted-foreground">
              {(active.progress?.done ?? 0) + (active.progress?.failed ?? 0)} of {Object.entries(active.progress ?? {}).filter(([k]) => k !== "scored").reduce((n, [, v]) => n + v, 0)} answers in
              {active.status === "scoring" ? `, ${active.progress?.scored ?? 0} read` : ""}. ChatGPT, Gemini and Google AI Mode take a few minutes to answer.
            </span>
            {active.error && <span className="text-warning">{active.error}</span>}
          </div>
        )}

        {!report ? (
          !active && <EmptyState title="No finished run yet. Run now to ask every question on every engine." />
        ) : (
          <>
            <section className="flex flex-col gap-4">
              <Verdict r={report} />
              <div className="flex flex-wrap gap-3">
                {(() => {
                  const own = report.overall.brands.find((b) => b.name === report.brand);
                  const n = report.overall.answers;
                  return (
                    <>
                      <Stat label="Recommended" value={pct(own?.recommended ?? 0, n)} detail={`${own?.recommended ?? 0} of ${n} answers`} />
                      <Stat label="Mentioned" value={pct(own?.mentioned ?? 0, n)} detail={`${own?.mentioned ?? 0} of ${n}`} />
                      <Stat label="Named first" value={own?.first ?? 0} detail="answers" />
                      <Stat label="Your site cited" value={report.overall.ownCited} detail="answers" />
                    </>
                  );
                })()}
              </div>
              <p className="text-[0.8125rem] text-muted-foreground">
                One answer per question per engine, on one day. Answers move between runs on their own; compare runs, not single answers. Branded questions are left out of every number.
                {report.failed ? ` ${report.failed} answers could not be collected.` : ""}
              </p>
            </section>

            <section className="flex flex-col gap-3">
              <SectionTitle hint="Share of voice: each brand's part of all recommendations.">Who AI recommends</SectionTitle>
              <DataTable head={["Brand", "Recommended", "Mentioned", "First", "Share of voice", ...report.byEngine.map((e) => e.label)]}>
                {[...report.overall.brands].sort((a, b) => b.recommended - a.recommended).map((b) => (
                  <tr key={b.name} className={b.name === report.brand ? "bg-accent/40" : undefined}>
                    <Td className="font-medium">{b.name}</Td>
                    <Td className="tabular">{b.recommended}</Td>
                    <Td className="tabular">{b.mentioned}</Td>
                    <Td className="tabular">{b.first}</Td>
                    <Td className="tabular">{Math.round(b.share * 100)}%</Td>
                    {report.byEngine.map((e) => {
                      const s = e.board.brands.find((x) => x.name === b.name);
                      return <Td key={e.engine} className="tabular">{s?.recommended ?? 0} / {e.board.answers}</Td>;
                    })}
                  </tr>
                ))}
              </DataTable>
              {report.byEngine.some((e) => e.surface === "api") && (
                <p className="text-[0.8125rem] text-muted-foreground">Columns marked (API) are a model with web search, not what people see in a consumer app.</p>
              )}
            </section>

            <section className="flex flex-col gap-3">
              <SectionTitle hint="Questions where a competitor was recommended and you were not. Questions close to buying first.">Questions you lost</SectionTitle>
              {report.lost.length ? (
                <DataTable head={["Question", "Recommended instead", "Engines", ""]}>
                  {report.lost.map((l) => (
                    <tr key={l.prompt_id}>
                      <Td>
                        <button className="text-left hover:underline" onClick={() => navigate(`/answers?run=${report.run.id}&prompt=${l.prompt_id}`)}>{l.text}</button>
                        <div className="text-[0.75rem] text-muted-foreground">{KIND_LABEL[l.kind]}</div>
                      </Td>
                      <Td>{l.instead.map((i) => `${i.name} (${i.engines})`).join(", ")}</Td>
                      <Td className="text-muted-foreground">{l.engines.join(", ")}</Td>
                      <Td className="text-right">
                        <Button variant="secondary" disabled={busy === `question:${l.prompt_id}`} onClick={() => handOff("question", l.prompt_id, report.run.id)}>
                          <Bot />Draft a fix
                        </Button>
                      </Td>
                    </tr>
                  ))}
                </DataTable>
              ) : (
                <p className="text-sm text-muted-foreground">None this run.</p>
              )}
            </section>

            {report.open.length > 0 && (
              <section className="flex flex-col gap-3">
                <SectionTitle hint="No engine recommended any vendor here: nobody owns these answers yet.">Up for grabs</SectionTitle>
                <ul className="flex flex-col gap-1.5 text-sm">
                  {report.open.map((o) => <li key={o.prompt_id}>{o.text} <span className="text-muted-foreground">· {KIND_LABEL[o.kind]}</span></li>)}
                </ul>
              </section>
            )}

            {report.untracked.length > 0 && (
              <section className="flex flex-col gap-3">
                <SectionTitle hint="Recommended in two or more answers but not tracked. Add the real competitors in Settings: the next run counts them.">Competitors you aren't tracking</SectionTitle>
                <div className="flex flex-wrap gap-2">
                  {report.untracked.map((u) => <Pill key={u.name} tone="slate">{u.name} · {u.answers}</Pill>)}
                </div>
              </section>
            )}

            {trend.length > 1 && (
              <section className="flex flex-col gap-3">
                <SectionTitle hint="Same questions, run after run. Only changes larger than the run-to-run noise mean something.">Over time</SectionTitle>
                <DataTable head={["Run", "Answers", "Mentioned", "Recommended"]}>
                  {[...trend].reverse().map((t) => (
                    <tr key={t.run_id}>
                      <Td>{when(t.started_at)}</Td>
                      <Td className="tabular">{t.answers}</Td>
                      <Td className="tabular">{pct(t.mentioned, t.answers)}</Td>
                      <Td className="tabular">{pct(t.recommended, t.answers)}</Td>
                    </tr>
                  ))}
                </DataTable>
              </section>
            )}
          </>
        )}
      </PageBody>
    </>
  );
}
