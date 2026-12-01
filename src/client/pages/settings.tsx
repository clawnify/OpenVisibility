import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api } from "../api";
import { useApp } from "../context";
import { useLoad } from "../hooks/use-load";
import type { EngineId, SettingsData } from "../types";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { PageBody, PageHeader, Pill, SectionTitle, when } from "../components/shared";

// DataForSEO location and language codes for the markets most teams sell in.
const MARKETS = [
  { label: "United States", location_code: 2840, language_code: "en" },
  { label: "United Kingdom", location_code: 2826, language_code: "en" },
  { label: "Canada", location_code: 2124, language_code: "en" },
  { label: "Australia", location_code: 2036, language_code: "en" },
  { label: "Germany", location_code: 2276, language_code: "de" },
  { label: "France", location_code: 2250, language_code: "fr" },
  { label: "Spain", location_code: 2724, language_code: "es" },
  { label: "Italy", location_code: 2380, language_code: "it" },
  { label: "Netherlands", location_code: 2528, language_code: "nl" },
];

const csv = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {hint && <span className="text-[0.8125rem] text-muted-foreground">{hint}</span>}
    </label>
  );
}

export function SettingsPage() {
  const { setError, refresh } = useApp();
  const { data, reload } = useLoad<SettingsData>("/api/settings");
  const agents = useLoad<{ agents: { id: string; name: string }[]; error?: string }>("/api/agents");
  const [form, setForm] = useState({ brand: "", domain: "", aliases: "", description: "" });
  const [comp, setComp] = useState({ name: "", domain: "" });

  useEffect(() => {
    if (data) setForm({ brand: data.settings.brand, domain: data.settings.domain, aliases: data.settings.aliases.join(", "), description: data.settings.description });
  }, [data]);

  if (!data) return <PageHeader title="Settings" />;
  const s = data.settings;

  const save = async (patch: Record<string, unknown>) => {
    try {
      await api("PATCH", "/api/settings", patch);
      await reload();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    }
  };
  const saveBrand = (e: React.FormEvent) => {
    e.preventDefault();
    void save({ brand: form.brand, domain: form.domain, aliases: csv(form.aliases), description: form.description });
  };
  const addCompetitor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!comp.name.trim()) return;
    try {
      await api("POST", "/api/competitors", { name: comp.name, domain: comp.domain });
      setComp({ name: "", domain: "" });
      await reload();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add");
    }
  };
  const toggleEngine = (id: EngineId) => {
    const next = s.engines.includes(id) ? s.engines.filter((e) => e !== id) : [...s.engines, id];
    void save({ engines: next });
  };
  const market = MARKETS.find((m) => m.location_code === s.location_code && m.language_code === s.language_code);

  return (
    <>
      <PageHeader title="Settings" />
      <PageBody className="max-w-3xl">
        <form onSubmit={saveBrand} className="flex flex-col gap-4">
          <SectionTitle>Your brand</SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name"><Input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} placeholder="Acme" /></Field>
            <Field label="Website"><Input value={form.domain} onChange={(e) => setForm({ ...form, domain: e.target.value })} placeholder="acme.com" /></Field>
          </div>
          <Field label="Other names" hint="Comma-separated names answers might use for you, such as a short name or the old name.">
            <Input value={form.aliases} onChange={(e) => setForm({ ...form, aliases: e.target.value })} />
          </Field>
          <Field label="What you sell, and to whom" hint="Suggested questions are written from this. Left empty, the offering pinned in your workspace's brand settings is used.">
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={3} />
          </Field>
          <div><Button type="submit">Save</Button></div>
        </form>

        <section className="flex flex-col gap-3">
          <SectionTitle hint="The brands AI recommends instead of you. Each run counts them; the Overview lists ones you missed.">Competitors</SectionTitle>
          <ul className="divide-y divide-border rounded-lg border border-border empty:hidden">
            {data.competitors.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="flex-1 font-medium">{c.name}</span>
                <span className="text-muted-foreground">{c.domain}</span>
                <Button size="icon" variant="ghost" aria-label={`Remove ${c.name}`} onClick={async () => { await api("DELETE", `/api/competitors/${c.id}`); await reload(); await refresh(); }}><Trash2 /></Button>
              </li>
            ))}
          </ul>
          <form onSubmit={addCompetitor} className="flex flex-wrap gap-2">
            <Input value={comp.name} onChange={(e) => setComp({ ...comp, name: e.target.value })} placeholder="Name" className="w-48" />
            <Input value={comp.domain} onChange={(e) => setComp({ ...comp, domain: e.target.value })} placeholder="competitor.com" className="w-56" />
            <Button type="submit" variant="secondary" disabled={!comp.name.trim()}><Plus />Add</Button>
          </form>
        </section>

        <section className="flex flex-col gap-3">
          <SectionTitle hint="Where your buyers are: answers are asked from there, in its language.">Market</SectionTitle>
          <select
            aria-label="Market"
            value={market ? String(market.location_code) : ""}
            onChange={(e) => { const m = MARKETS.find((x) => String(x.location_code) === e.target.value); if (m) void save({ location_code: m.location_code, language_code: m.language_code }); }}
            className="h-7 w-64 rounded-[0.5rem] border border-input bg-card px-2 text-sm"
          >
            {!market && <option value="">Location {s.location_code} · {s.language_code}</option>}
            {MARKETS.map((m) => <option key={m.location_code} value={m.location_code}>{m.label}</option>)}
          </select>
        </section>

        <section className="flex flex-col gap-3">
          <SectionTitle
            hint="ChatGPT, Gemini and Google AI Mode are read through DataForSEO as people see them in the apps (about $0.001 per answer on its standard queue)."
            action={data.dataforseo ? <Pill tone="success">DataForSEO connected</Pill> : <Pill tone="warning">DataForSEO not connected</Pill>}
          >
            Engines
          </SectionTitle>
          <ul className="flex flex-col gap-2">
            {data.engines.map((e) => (
              <li key={e.id}>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={s.engines.includes(e.id)} onChange={() => toggleEngine(e.id)} />
                  <span>{e.label}</span>
                  {e.surface === "api" && <span className="text-[0.8125rem] text-muted-foreground">a model with web search on your Clawnify credits; not what people see in an app</span>}
                  {data.skipped.includes(e.id) && <Pill tone="warning">Skipped until DataForSEO is connected</Pill>}
                </label>
              </li>
            ))}
          </ul>
        </section>

        <section className="flex flex-col gap-3">
          <SectionTitle hint={s.cadence === "weekly" && s.next_run_at ? `Next run ${when(s.next_run_at)}.` : "Runs start only when you press Run now."}>Schedule</SectionTitle>
          <div className="flex gap-4 text-sm">
            {(["weekly", "off"] as const).map((c) => (
              <label key={c} className="flex items-center gap-2">
                <input type="radio" name="cadence" checked={s.cadence === c} onChange={() => void save({ cadence: c })} />
                {c === "weekly" ? "Every week" : "Only when I run it"}
              </label>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <SectionTitle hint="The agent that drafts fixes when you hand one over.">Agent</SectionTitle>
          {agents.data?.agents.length ? (
            <select aria-label="Agent" value={s.agent_id ?? ""} onChange={(e) => void save({ agent_id: e.target.value || null })} className="h-7 w-64 rounded-[0.5rem] border border-input bg-card px-2 text-sm">
              <option value="">{agents.data.agents.length === 1 ? agents.data.agents[0].name : "Choose an agent"}</option>
              {agents.data.agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          ) : (
            <p className="text-sm text-muted-foreground">This workspace has no agent yet.</p>
          )}
        </section>
      </PageBody>
    </>
  );
}
