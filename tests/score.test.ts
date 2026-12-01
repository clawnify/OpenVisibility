import { test } from "node:test";
import assert from "node:assert/strict";
import { bareDomain, citesDomain, cleanCitations, firstIndex, knownBrands, mentionsIn, scoreboard } from "../src/server/score.ts";
import { readPosted, readResult, stripHighlights } from "../src/server/engines.ts";

const lumen = { name: "Lumen", domain: "lumenauth.dev", aliases: ["Lumen Auth"] };
const keystone = { name: "Keystone", domain: "keystone.io", aliases: [] };

test("bareDomain strips scheme, www, path and port", () => {
  assert.equal(bareDomain("https://www.Example.com:443/pricing?x=1"), "example.com");
  assert.equal(bareDomain("example.com"), "example.com");
  assert.equal(bareDomain(""), "");
});

test("a name matches only as a whole word", () => {
  assert.equal(firstIndex("Try Lumenate for this", lumen), -1);
  assert.ok(firstIndex("Try Lumen for this", lumen) > 0);
  assert.ok(firstIndex("see lumenauth.dev/docs", lumen) > 0);
});

test("mentions come back in order of first mention", () => {
  assert.deepEqual(mentionsIn("Keystone is popular. Lumen Auth is newer. Keystone again.", [lumen, keystone]), ["Keystone", "Lumen"]);
  assert.deepEqual(mentionsIn("Nobody here", [lumen, keystone]), []);
});

test("own site counts as cited on a subdomain, not on a lookalike", () => {
  assert.equal(citesDomain([{ url: "https://docs.lumenauth.dev/x", domain: "docs.lumenauth.dev" }], "lumenauth.dev"), true);
  assert.equal(citesDomain([{ url: "https://notlumenauth.dev", domain: "notlumenauth.dev" }], "lumenauth.dev"), false);
});

test("citations are de-duplicated by URL and get a domain", () => {
  const c = cleanCitations([{ url: "https://www.a.com/1" }, { url: "https://www.a.com/1" }, { url: "" }, { url: "https://b.org/x", title: "B" }]);
  assert.deepEqual(c, [{ url: "https://www.a.com/1", domain: "a.com" }, { url: "https://b.org/x", domain: "b.org", title: "B" }]);
});

test("knownBrands keeps tracked names only, by alias too, once each", () => {
  assert.deepEqual(knownBrands(["lumen auth", "Keystone", "Other", "Lumen", 3], [lumen, keystone]), ["Lumen", "Keystone"]);
});

test("the scoreboard leaves branded questions out", () => {
  const board = scoreboard(
    [
      { engine: "chatgpt", prompt_kind: "category", mentions: ["Keystone", "Lumen"], recommended: ["Keystone", "Lumen"], own_cited: false },
      { engine: "chatgpt", prompt_kind: "buyer", mentions: ["Keystone"], recommended: ["Keystone"], own_cited: true },
      { engine: "chatgpt", prompt_kind: "branded", mentions: ["Lumen"], recommended: ["Lumen"], own_cited: true },
    ],
    ["Lumen", "Keystone"],
  );
  assert.equal(board.answers, 2);
  assert.equal(board.ownCited, 1);
  const [l, k] = board.brands;
  assert.deepEqual([l.recommended, l.first, l.mentioned], [1, 0, 1]);
  assert.deepEqual([k.recommended, k.first], [2, 2]);
  assert.equal(Math.round(k.share * 100), 67);
});

test("AI Mode answers lose Google's highlight markers and keep their references", () => {
  const r = readResult("google_ai_mode", {
    items: [{ type: "ai_overview", markdown: "If you like Retool—` [Highlight start] drag and drop [Highlight end] `—try Appsmith.", references: [{ url: "https://appsmith.com/a", domain: "appsmith.com" }] }],
  });
  assert.equal(r.text, "If you like Retool—drag and drop—try Appsmith.");
  assert.deepEqual(r.citations.map((c) => c.domain), ["appsmith.com"]);
});

test("ChatGPT answers cite their sources, not the searches they ran", () => {
  const r = readResult("chatgpt", { markdown: "Use X.", sources: [{ url: "https://x.com/a" }], search_results: [{ url: "https://y.com" }] });
  assert.deepEqual(r.citations.map((c) => c.domain), ["x.com"]);
});

test("posted tasks are matched by the tag DataForSEO echoes in data.tag", () => {
  // Shape of a real task_post answer (ChatGPT scraper, 2026-12-01), trimmed.
  const posted = readPosted({
    status_code: 20000,
    status_message: "Ok.",
    tasks: [
      { id: "12012049-1658-0626-0000-0e48ef5fca4d", status_code: 20100, status_message: "Task Created.", data: { tag: "a1" }, result: null },
      { id: "x", status_code: 40501, status_message: "Invalid Field: 'keyword'.", data: { tag: "a2" }, result: null },
    ],
  });
  assert.deepEqual(posted.get("a1"), { taskId: "12012049-1658-0626-0000-0e48ef5fca4d" });
  assert.deepEqual(posted.get("a2"), { error: "Invalid Field: 'keyword'." });
});

test("highlight markers never glue two words together", () => {
  // Seen live: "is` [Highlight start]generally" came out as "isgenerally".
  assert.equal(stripHighlights("Clawnify is` [Highlight start]generally [Highlight end] `not tailored"), "Clawnify is generally not tailored");
  assert.equal(stripHighlights("Retool—` [Highlight start] drag and drop [Highlight end] `—try"), "Retool—drag and drop—try");
});
