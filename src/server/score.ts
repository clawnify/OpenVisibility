// Pure scoring: which tracked brands an answer names, in what order, and
// whether it cites the brand's own site. No I/O here, so it is tested on its own.
// Mentions, citations and recommendations are three different things, counted apart.

export interface Brand {
  /** The name shown in the app. */
  name: string;
  domain: string;
  aliases: string[];
}

export interface Citation {
  url: string;
  domain: string;
  title?: string;
}

/** A domain without scheme, www, path or port, lower case. */
export function bareDomain(input: string): string {
  let s = input.trim().toLowerCase();
  if (!s) return "";
  s = s.replace(/^[a-z]+:\/\//, "").split(/[/?#]/)[0].split(":")[0];
  return s.replace(/^www\./, "");
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Where a brand is first named in the text, or -1. A name matches as a whole
 * word (not "Lumen" inside "Lumenate"), case-insensitive; the domain matches too.
 */
export function firstIndex(text: string, brand: Brand): number {
  const terms = [brand.name, ...brand.aliases].map((t) => t.trim()).filter((t) => t.length >= 2);
  const domain = bareDomain(brand.domain);
  if (domain) terms.push(domain);
  let best = -1;
  for (const term of terms) {
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escape(term)}(?=$|[^\\p{L}\\p{N}])`, "iu");
    const m = re.exec(text);
    if (m) {
      const at = m.index + m[1].length;
      if (best === -1 || at < best) best = at;
    }
  }
  return best;
}

/** The tracked brands an answer names, in order of first mention. */
export function mentionsIn(text: string, brands: Brand[]): string[] {
  return brands
    .map((b) => ({ name: b.name, at: firstIndex(text, b) }))
    .filter((m) => m.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((m) => m.name);
}

/** Whether any citation is on the brand's own domain or a subdomain of it. */
export function citesDomain(citations: Citation[], domain: string): boolean {
  const own = bareDomain(domain);
  if (!own) return false;
  return citations.some((c) => {
    const d = bareDomain(c.domain || c.url);
    return d === own || d.endsWith(`.${own}`);
  });
}

/** Citations with a domain filled in and duplicates by URL removed, in order. */
export function cleanCitations(raw: Array<{ url?: string | null; domain?: string | null; title?: string | null }>): Citation[] {
  const seen = new Set<string>();
  const out: Citation[] = [];
  for (const r of raw) {
    const url = (r.url ?? "").trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({ url, domain: bareDomain(r.domain || url), ...(r.title ? { title: r.title } : {}) });
  }
  return out;
}

/** Keeps only names that are tracked brands, in the given order, once each. */
export function knownBrands(names: unknown, brands: Brand[]): string[] {
  if (!Array.isArray(names)) return [];
  const byLower = new Map(brands.flatMap((b) => [b.name, ...b.aliases].map((n) => [n.toLowerCase(), b.name] as const)));
  const out: string[] = [];
  for (const n of names) {
    if (typeof n !== "string") continue;
    const name = byLower.get(n.trim().toLowerCase());
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

export interface ScoredAnswer {
  engine: string;
  prompt_kind: string;
  mentions: string[];
  recommended: string[];
  own_cited: boolean;
}

export interface BrandScore {
  name: string;
  /** Answers that name it. */
  mentioned: number;
  /** Answers that recommend it. */
  recommended: number;
  /** Answers where it is the first brand recommended. */
  first: number;
  /** Share of all recommendations across tracked brands, 0 to 1. */
  share: number;
}

export interface Scoreboard {
  /** Answers counted: branded prompts are left out. */
  answers: number;
  ownCited: number;
  brands: BrandScore[];
}

/** The scoreboard over a set of scored answers. Branded prompts never count. */
export function scoreboard(answers: ScoredAnswer[], brandNames: string[]): Scoreboard {
  const counted = answers.filter((a) => a.prompt_kind !== "branded");
  const totalRecs = counted.reduce((n, a) => n + a.recommended.length, 0);
  const brands = brandNames.map((name) => {
    const recommended = counted.filter((a) => a.recommended.includes(name)).length;
    return {
      name,
      mentioned: counted.filter((a) => a.mentions.includes(name)).length,
      recommended,
      first: counted.filter((a) => a.recommended[0] === name).length,
      share: totalRecs ? counted.reduce((n, a) => n + a.recommended.filter((r) => r === name).length, 0) / totalRecs : 0,
    };
  });
  return { answers: counted.length, ownCited: counted.filter((a) => a.own_cited).length, brands };
}
