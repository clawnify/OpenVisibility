import { useState, useEffect, useCallback } from "react";

export type Route =
  | { name: "overview" }
  | { name: "questions" }
  | { name: "answers"; run?: string; prompt?: string; engine?: string; answer?: string }
  | { name: "sources" }
  | { name: "fixes"; open?: string }
  | { name: "settings" }
  | { name: "not-found" };

function parse(pathname: string, search: string): Route {
  const q = new URLSearchParams(search);
  const opt = (k: string) => q.get(k) || undefined;
  if (pathname === "/" || pathname === "/overview") return { name: "overview" };
  if (pathname === "/questions") return { name: "questions" };
  if (pathname === "/answers") return { name: "answers", run: opt("run"), prompt: opt("prompt"), engine: opt("engine"), answer: opt("answer") };
  if (pathname === "/sources") return { name: "sources" };
  if (pathname === "/fixes") return { name: "fixes", open: opt("open") };
  if (pathname === "/settings") return { name: "settings" };
  return { name: "not-found" };
}

const current = () => window.location.pathname + window.location.search;

export function useRouter() {
  const [path, setPath] = useState<string>(current);
  const navigate = useCallback((to: string, opts?: { replace?: boolean }) => {
    if (to === current()) return;
    if (opts?.replace) window.history.replaceState(null, "", to);
    else window.history.pushState(null, "", to);
    setPath(current());
  }, []);
  useEffect(() => {
    const handler = () => setPath(current());
    window.addEventListener("popstate", handler);
    return () => window.removeEventListener("popstate", handler);
  }, []);
  const url = new URL(path, window.location.origin);
  return { path, route: parse(url.pathname, url.search), navigate };
}

export type Navigate = (to: string, opts?: { replace?: boolean }) => void;
