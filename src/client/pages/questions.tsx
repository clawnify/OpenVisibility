import { useState } from "react";
import { Plus, Sparkles, Trash2 } from "lucide-react";
import { api } from "../api";
import { useApp } from "../context";
import { useLoad } from "../hooks/use-load";
import type { Prompt, PromptKind } from "../types";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { EmptyState, KIND_LABEL, KIND_TONE, PageBody, PageHeader, Pill, SectionTitle } from "../components/shared";

const KINDS: PromptKind[] = ["category", "buyer", "branded"];
const HINT: Record<PromptKind, string> = {
  category: "How people who know the category ask: \"best X for Y\", \"alternatives to Z\", \"X vs Y\", price.",
  buyer: "The problem in the buyer's own words, without the category's product words.",
  branded: "Name your brand. A fact check on what AI says about you; never counted in the score.",
};

function KindSelect({ value, onChange }: { value: PromptKind; onChange: (k: PromptKind) => void }) {
  return (
    <select aria-label="Kind" value={value} onChange={(e) => onChange(e.target.value as PromptKind)} className="h-7 rounded-[0.5rem] border border-input bg-card px-2 text-sm">
      {KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
    </select>
  );
}

export function QuestionsPage() {
  const { setError, refresh } = useApp();
  const { data, reload } = useLoad<{ prompts: Prompt[] }>("/api/prompts");
  const [text, setText] = useState("");
  const [kind, setKind] = useState<PromptKind>("category");
  const [suggestions, setSuggestions] = useState<{ text: string; kind: PromptKind; pick: boolean }[] | null>(null);
  const [busy, setBusy] = useState(false);

  const call = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await reload();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work");
    }
  };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (text.trim().length < 3) return;
    void call(async () => {
      await api("POST", "/api/prompts", { prompts: [{ text: text.trim(), kind }] });
      setText("");
    });
  };

  const suggest = async () => {
    setBusy(true);
    try {
      const r = await api<{ suggestions: { text: string; kind: PromptKind }[] }>("POST", "/api/prompts/suggest");
      setSuggestions(r.suggestions.map((s) => ({ ...s, pick: true })));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not suggest questions");
    } finally {
      setBusy(false);
    }
  };

  const addPicked = () =>
    void call(async () => {
      const picked = (suggestions ?? []).filter((s) => s.pick).map(({ text, kind }) => ({ text, kind }));
      if (picked.length) await api("POST", "/api/prompts", { prompts: picked });
      setSuggestions(null);
    });

  const prompts = data?.prompts ?? [];
  const active = prompts.filter((p) => p.active).length;

  return (
    <>
      <PageHeader title="Questions" meta={`${active} asked on each run`}>
        <Button variant="secondary" onClick={suggest} disabled={busy}><Sparkles />{busy ? "Writing…" : "Suggest questions"}</Button>
      </PageHeader>
      <PageBody>
        <form onSubmit={add} className="flex flex-wrap items-center gap-2">
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="A question a buyer would ask ChatGPT" className="min-w-64 flex-1" />
          <KindSelect value={kind} onChange={setKind} />
          <Button type="submit" disabled={text.trim().length < 3}><Plus />Add</Button>
        </form>

        {suggestions && (
          <section className="flex flex-col gap-3 rounded-lg border border-border p-4">
            <SectionTitle
              hint="Untick the ones your buyers would never ask. A wrong question wastes every run after it."
              action={
                <div className="flex gap-2">
                  <Button variant="ghost" onClick={() => setSuggestions(null)}>Discard</Button>
                  <Button onClick={addPicked}>Add {suggestions.filter((s) => s.pick).length}</Button>
                </div>
              }
            >
              Suggested questions
            </SectionTitle>
            <ul className="flex flex-col gap-1.5">
              {suggestions.map((s, i) => (
                <li key={i}>
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-1" checked={s.pick} onChange={() => setSuggestions((all) => all!.map((x, j) => (j === i ? { ...x, pick: !x.pick } : x)))} />
                    <span className="flex-1">{s.text}</span>
                    <Pill tone={KIND_TONE[s.kind]}>{KIND_LABEL[s.kind]}</Pill>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!prompts.length && !suggestions ? (
          <EmptyState title="No questions yet. Add the questions your buyers ask AI, or let the app suggest a first set from your brand and competitors." />
        ) : (
          KINDS.map((k) => {
            const list = prompts.filter((p) => p.kind === k);
            if (!list.length) return null;
            return (
              <section key={k} className="flex flex-col gap-2">
                <SectionTitle hint={HINT[k]}>{KIND_LABEL[k]} · {list.length}</SectionTitle>
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {list.map((p) => (
                    <li key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                      <input type="checkbox" aria-label="Ask on each run" checked={p.active} onChange={() => void call(() => api("PATCH", `/api/prompts/${p.id}`, { active: !p.active }))} />
                      <span className={p.active ? "flex-1" : "flex-1 text-muted-foreground line-through"}>{p.text}</span>
                      <KindSelect value={p.kind} onChange={(kind) => void call(() => api("PATCH", `/api/prompts/${p.id}`, { kind }))} />
                      <Button size="icon" variant="ghost" aria-label="Delete question" onClick={() => void call(() => api("DELETE", `/api/prompts/${p.id}`))}><Trash2 /></Button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </PageBody>
    </>
  );
}
