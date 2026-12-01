import { X } from "lucide-react";
import { useLoad } from "../hooks/use-load";
import type { Navigate } from "../hooks/use-router";
import type { Handoff } from "../types";
import { Button } from "../components/ui/button";
import { EmptyState, PageBody, PageHeader, Pill, when } from "../components/shared";

const STATUS = { sent: { tone: "slate", label: "With the agent" }, done: { tone: "success", label: "Draft ready" }, failed: { tone: "danger", label: "Failed" } } as const;

export function FixesPage({ open, navigate }: { open?: string; navigate: Navigate }) {
  const { data } = useLoad<{ handoffs: Handoff[] }>("/api/handoffs");
  const list = data?.handoffs ?? [];
  const current = list.find((h) => h.id === open);
  return (
    <>
      <PageHeader title="Fixes" meta={list.length ? `${list.length} handed to the agent` : undefined} />
      <div className="flex min-h-0 flex-1">
        {!list.length ? (
          <EmptyState title="Findings you hand to your agent appear here with its draft: a page, a comparison, a correction or an outreach email. Nothing is published or sent without you." />
        ) : (
          <PageBody className="gap-0 px-0 py-0 md:px-0">
            <ul className="divide-y divide-border">
              {list.map((h) => (
                <li key={h.id}>
                  <button className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-accent/40 md:px-6 ${h.id === open ? "bg-accent/60" : ""}`} onClick={() => navigate(`/fixes?open=${h.id}`)}>
                    <span className="flex-1">{h.title}</span>
                    <span className="text-[0.8125rem] text-muted-foreground">{when(h.updated_at)}</span>
                    <Pill tone={STATUS[h.status].tone}>{STATUS[h.status].label}</Pill>
                  </button>
                </li>
              ))}
            </ul>
          </PageBody>
        )}
        {current && (
          <aside className="flex w-full min-w-0 flex-col border-l border-border md:w-[38rem]">
            <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
              <div className="text-sm font-medium">{current.title}</div>
              <Button size="icon" variant="ghost" aria-label="Close" onClick={() => navigate("/fixes")}><X /></Button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 text-sm">
              <section className="flex flex-col gap-1.5">
                <div className="font-medium">The agent's draft</div>
                {current.result ? <div className="whitespace-pre-wrap break-words leading-relaxed">{current.result}</div> : <p className="text-muted-foreground">Not handed in yet. The agent works on it in the background.</p>}
              </section>
              <details>
                <summary className="cursor-pointer text-muted-foreground">The finding it was given</summary>
                <div className="mt-2 whitespace-pre-wrap break-words text-[0.8125rem] text-muted-foreground">{current.detail}</div>
              </details>
            </div>
          </aside>
        )}
      </div>
    </>
  );
}
