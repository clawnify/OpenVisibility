# OpenVisibility: The Open-Source AI Visibility Tracker

See how often ChatGPT, Gemini and Google AI Mode recommend your brand to the people who are about to buy, who they recommend instead, and which sites those answers are built from. An open-source alternative to Profound, Peec AI and Otterly, on your own data provider account, with no per-prompt subscription.

An open-source app template provided by [Clawnify.com](https://clawnify.com).

[![Deploy with Clawnify](https://app.clawnify.com/deploy-button.svg)](https://app.clawnify.com/deploy?repo=clawnify/OpenVisibility)

## What it does

**Questions**
- Tracks the questions your buyers ask AI, in two kinds kept apart: **category words** ("best scheduling software for clinics") and **buyer words** (the problem in their own words, without the category's jargon). The gap between the two is usually the finding.
- **Branded** questions check what AI says about you, and never count toward the score.
- Suggests a first set from your brand, what you sell and your competitors. You keep only the ones your buyers would ask.

**Answers, as buyers see them**
- ChatGPT, Gemini and Google AI Mode are read through [DataForSEO](https://dataforseo.com) the way a person sees them in the app, with the sources each answer cites. Pay as you go on your own account, about a tenth of a cent per answer.
- A built-in engine (a model with web search) works without DataForSEO. It is labelled as an API answer everywhere, because API answers can differ from what people see in the apps.
- Every answer is kept word for word, so any number can be checked against the answer behind it.

**Score**
- Mentions, citations and recommendations are counted apart: being named is not being recommended.
- Recommended, mentioned, named first and your own site cited, per engine and overall, with share of voice against each competitor.
- **Questions you lost**: a competitor was recommended and you were not, questions close to buying first.
- **Up for grabs**: questions where no vendor is recommended at all.
- **Competitors you aren't tracking**: brands AI keeps recommending that are not on your list.
- **Sources**: the sites the answers cite, and how often they back a competitor and not you.

**Fix**
- Hand any lost question or source to your Clawnify agent. It drafts the fix (a page that answers the question, an honest comparison, a correction, a pitch to the author of a list that leaves you out) and hands the draft back here. Nothing is published or sent without you.

**Over time**
- Runs every week on its own, with the same questions asked the same way, so the trend means something.

## Honest limits

- One answer per question per engine per run. Answers move between runs on their own; read the trend, not one answer.
- Asking Google AI Mode questions on a schedule can add impressions to your own Search Console that no person made. Keep it in mind when reading those numbers.

## Stack

| Layer | |
|---|---|
| UI | React 19, Tailwind CSS |
| API | Hono, typed OpenAPI routes |
| Database | SQLite |
| Answers | DataForSEO (ChatGPT, Gemini, Google AI Mode) or a model with web search |
| Scheduling | Clawnify queue |

## Run it locally

```bash
pnpm install
pnpm dev        # UI on :5173, API on :8787
pnpm test
```

<!-- clawnify:access:start -->
## Sign-in and access

On [Clawnify](https://clawnify.com), sign-in, access and roles are run by the platform, not written into this app: they are the code where one mistake exposes your data.

- **One sign-in for every app.** Your team signs in to Clawnify once. This app has no login page, password reset or user table of its own.
- **Private by default.** Only your workspace's members and agents can open it. Every other request is refused before it reaches the app's code. Owners can require two-factor sign-in.
- **People and roles.** Each request carries the verified person (`user(c)` from `@clawnify/app`), and `members(env)` (0.4.20 and later) lists the workspace with names, photos and roles. `hasRole(c, "admin")` keeps an action to admins on Team plans and above.
- **Public only where declared.** As shipped, `clawnify.json` opens these paths to anyone under `api.public_routes`: `/api/run` (POST). Everything else stays private.

Running this app outside Clawnify? There is no sign-in in the code, so put your own in front of it. [How access works](https://docs.clawnify.com/concepts/apps/#who-can-open-your-app)
<!-- clawnify:access:end -->

## License

MIT
