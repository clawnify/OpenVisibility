import { useCallback, useEffect, useMemo, useState } from "react";
import { AppNav, reportLocation, useChatCommands, useHostChanges, useHostNavigate, type AppNavItem } from "@clawnify/app/client";
import { api } from "./api";
import { AppContext, type AppState } from "./context";
import { useRouter, type Route } from "./hooks/use-router";
import { ErrorBanner } from "./components/error-banner";
import { TooltipProvider } from "./components/ui/tooltip";
import { OverviewPage } from "./pages/overview";
import { QuestionsPage } from "./pages/questions";
import { AnswersPage } from "./pages/answers";
import { SourcesPage } from "./pages/sources";
import { FixesPage } from "./pages/fixes";
import { SettingsPage } from "./pages/settings";
import type { Overview } from "./types";

// One definition of the navigation: <AppNav> paints it as this app's own
// sidebar when opened directly, and hands it to the Clawnify dashboard's
// sidebar when embedded there.
const MAIN: AppNavItem[] = [
  { id: "home", label: "Overview", href: "/", home: true },
  { id: "overview", label: "Overview", href: "/overview", icon: "bar-chart-3", color: "blue" },
  { id: "questions", label: "Questions", href: "/questions", icon: "message-square", color: "violet" },
  { id: "answers", label: "Answers", href: "/answers", icon: "inbox", color: "green" },
  { id: "sources", label: "Sources", href: "/sources", icon: "link", color: "orange" },
  { id: "fixes", label: "Fixes", href: "/fixes", icon: "bot", color: "pink" },
];
const SETTINGS: AppNavItem[] = [{ id: "settings", label: "Settings", href: "/settings", icon: "settings" }];

const activeFor = (route: Route) => (route.name === "not-found" ? "" : route.name);

// The chat's "/" menu while the app is open.
const COMMANDS = [
  { id: "explain", label: "Explain my AI visibility", prompt: "In OpenVisibility, read the latest run and tell me in plain words where I stand, who AI recommends instead of me, and the three fixes that would move the most buyer questions." },
  { id: "questions", label: "Improve my questions", prompt: "In OpenVisibility, review my tracked questions: suggest buyer questions I'm missing, in my buyers' own words, and add the ones I approve." },
  { id: "competitors", label: "Find missing competitors", prompt: "In OpenVisibility, look at the competitors AI recommends that I'm not tracking, and add the real ones after asking me." },
];

export function App() {
  const { path, route, navigate } = useRouter();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setOverview(await api<Overview>("GET", "/api/overview"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // A run in progress: check again every 20 seconds until it finishes.
  useEffect(() => {
    if (!overview?.active) return;
    const t = setInterval(() => void refresh(), 20_000);
    return () => clearInterval(t);
  }, [overview?.active, refresh]);

  useEffect(() => {
    reportLocation(path);
  }, [path]);

  useHostNavigate((to) => navigate(to));
  useHostChanges(() => {
    void refresh();
  });
  useChatCommands(COMMANDS);

  const state = useMemo<AppState>(() => ({ overview, refresh, error, setError }), [overview, refresh, error]);
  const lost = overview?.report?.lost.length ?? 0;
  const groups = [
    { items: MAIN.map((n) => (n.id === "overview" && lost ? { ...n, count: lost } : n)) },
    { label: "Settings", items: SETTINGS },
  ];

  return (
    <AppContext.Provider value={state}>
      <TooltipProvider delayDuration={200}>
        <div className="flex h-screen min-h-0 flex-col overflow-hidden bg-background text-foreground md:flex-row">
          <div className="relative flex shrink-0">
            <AppNav title="OpenVisibility" icon="bar-chart-3" groups={groups} active={activeFor(route)} onNavigate={(item) => navigate(item.href ?? "/")} />
          </div>
          <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
            {route.name === "overview" && <OverviewPage navigate={navigate} />}
            {route.name === "questions" && <QuestionsPage />}
            {route.name === "answers" && <AnswersPage route={route} navigate={navigate} />}
            {route.name === "sources" && <SourcesPage navigate={navigate} />}
            {route.name === "fixes" && <FixesPage open={route.open} navigate={navigate} />}
            {route.name === "settings" && <SettingsPage />}
            {route.name === "not-found" && (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-12 text-center">
                <h1 className="text-xl font-semibold">Not found</h1>
                <button className="text-sm text-primary hover:underline" onClick={() => navigate("/")}>Back to the overview</button>
              </div>
            )}
          </main>
          <ErrorBanner />
        </div>
      </TooltipProvider>
    </AppContext.Provider>
  );
}
