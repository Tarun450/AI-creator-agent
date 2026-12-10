<div align="center">

# AI Creator Agent

**An n8n workflow that runs a technology account on X: research, judgement, writing, and a gate that is allowed to say no.**

[![validate](https://github.com/Tarun450/X-tweet-AI-agent/actions/workflows/validate.yml/badge.svg)](https://github.com/Tarun450/X-tweet-AI-agent/actions/workflows/validate.yml)
[![license](https://img.shields.io/github/license/Tarun450/X-tweet-AI-agent)](LICENSE)
[![n8n](https://img.shields.io/badge/n8n-workflow-ea4b71)](https://n8n.io)
[![dependencies](https://img.shields.io/badge/runtime%20dependencies-0-3fb950)](#repository-layout)
[![stars](https://img.shields.io/github/stars/Tarun450/X-tweet-AI-agent?style=flat)](https://github.com/Tarun450/X-tweet-AI-agent/stargazers)

[Quickstart](#quickstart) · [How it works](#how-it-works) · [Configuration](#configuration) · [Docs](#documentation) · [Limitations](#honest-limitations)

</div>

---

## What this is

One importable n8n workflow. Every morning it reads a few dozen items from Hacker News, GitHub, arXiv and a security feed, throws almost all of them away, writes a single post in a fixed editorial voice, scores itself on five criteria, and publishes only if the result clears a hard threshold.

If nothing clears the bar, it publishes nothing. That is the feature, not a bug.

This is not an auto-tweeter. It is an editorial pipeline that happens to end in an API call. Most of the workflow exists to stop bad posts, not to produce posts.

**What it does not do:** chase trends, farm engagement, argue in replies, or post "10 AI tools you need". The voice and the refusal rules are defined in [`workflow-source/persona.md`](workflow-source/persona.md) and enforced twice — once in the prompt, and once in code that the model cannot talk its way past.

## How it works

```text
            ┌──────────────────┐
            │  Daily trigger   │  13:00 UTC
            └────────┬─────────┘
                     ▼
            ┌──────────────────┐
            │     Config       │  identity, model, thresholds
            └────────┬─────────┘
      ┌──────────┬───┴──────┬────────────┐
      ▼          ▼          ▼            ▼
┌──────────┐┌──────────┐┌──────────┐┌──────────────┐
│ Hacker   ││ GitHub   ││ arXiv    ││ Security     │
│ News     ││ new+star ││ cs.AI    ││ news         │
└────┬─────┘└────┬─────┘└────┬─────┘└──────┬───────┘
     └───────────┴───────────┴─────────────┘
                     ▼
          ┌────────────────────┐
          │ Normalise + Dedupe │  merge, score, drop repeats
          └─────────┬──────────┘
                    ▼
          ┌────────────────────┐
          │ Build LLM request  │  persona + candidates + memory
          └─────────┬──────────┘
                    ▼
          ┌────────────────────┐
          │     Curate (LLM)   │  pick, write, self-score
          └─────────┬──────────┘
                    ▼
          ┌────────────────────┐
          │ Parse + Quality    │  ← the part that matters
          │ Filter             │
          └─────────┬──────────┘
                    ▼
              ◆ gate ◆  ── no ──▶ Log Skip
                    │ yes
              ◆ dry run ◆ ── yes ─▶ Draft Only
                    │ no
                    ▼
             ┌─────────────┐      ┌───────────────────┐
             │ Publish to X│ ───▶ │ Record + Remember │
             └─────────────┘      └───────────────────┘
```

Every node is a plain n8n node: four HTTP/RSS fetches, one API call, and seven Code nodes. No sub-workflows, no custom packages, no LangChain nodes to version-pin.

## The quality gate

The model proposes. This table decides.

| Check | Rule |
| --- | --- |
| Model decision | must be `publish` |
| Self-score, average | ≥ `minAverageScore` (8.4) |
| Self-score, each of 5 criteria | ≥ `minPerCriterion` (7) |
| Factual risk | `low` only — `medium` means a human should verify |
| Banned phrasing | 23 patterns incl. "game-changer", "unlock the power", "nobody talks about" |
| Hashtags | at most 1 |
| Links | at most 1 |
| @mentions | at most 1 |
| Length | 90–275 characters, overshoot trimmed on a sentence boundary |
| Similarity to recent posts | under 50% word overlap |
| Source URL | required |

A reject does not fail the workflow. It writes the reasons to the `Log Skip` node, which is the most useful node in the workflow: it is how you learn whether your thresholds are honest or your prompt is weak.

## Quickstart

**Requirements:** n8n 1.30+, an OpenAI-compatible LLM key, an X developer account with OAuth 1.0a keys.

1. **Import** — in n8n: *Workflows → ⋯ → Import from File* → [`workflows/x-tweet-ai-agent.json`](workflows/x-tweet-ai-agent.json).
2. **Configure** — open the `Config` node, set `handle`, `model`, `endpoint`.
3. **LLM credential** — select `Curate (LLM)` → *Authentication: Header Auth* → create one with header `Authorization` and value `Bearer <your-key>`.
4. **X credential** — select `Publish to X` → create an *X (Twitter) OAuth1 API* credential. App permissions must be **Read and Write**, and the access token must be generated *after* that. See [docs/SETUP.md](docs/SETUP.md).
5. **Dry run** — leave `dryRun: true`, click *Execute workflow*. Read the `Draft Only` output.
6. **Go live** — set `dryRun: false`, activate the workflow.

The first run will probably skip. That is the gate working, not the workflow being broken. Check `Log Skip` → `issues`.

## Configuration

Everything lives in one node. `Config` is the only node you normally open.

| Key | Default | What it does |
| --- | --- | --- |
| `handle` | `@yourhandle` | Given to the model so it does not write in someone else's voice |
| `endpoint` | OpenRouter | Any OpenAI-compatible `/chat/completions` URL |
| `model` | `anthropic/claude-sonnet-4.5` | Model id, provider-specific |
| `temperature` | `0.85` | Some variation between days is wanted |
| `maxTokens` | `1200` | One post + JSON, never near the limit |
| `jsonMode` | `true` | Set `false` for models without `response_format` |
| `dryRun` | `true` | `true` = draft only, nothing published |
| `minAverageScore` | `8.4` | Average of the five self-scores |
| `minPerCriterion` | `7` | Floor for each criterion |
| `maxTweetChars` | `275` | Hard limit, 5 characters of headroom |
| `candidatesForLLM` | `28` | How many items reach the prompt |
| `memorySize` | `150` | How many past posts to remember |
| `language` | `English` | Output language |
| `allowedTypes` | 10 values | Constrains the content type the model may pick |
| `bannedPhrases` | 23 values | Substring match, case-insensitive, hard reject |

### Sources

| Node | Endpoint | Ranking signal |
| --- | --- | --- |
| Hacker News | Algolia front-page search | points + comments |
| GitHub | repos created in the last 10 days, > 25 stars | stars |
| arXiv | `cs.AI` RSS | recency |
| Security | The Hacker News RSS | recency |

Each source continues on error and retries twice, so one dead feed does not cost you the day. No source may contribute more than a quarter of the candidate list.

## Memory

After a successful publish, `Record + Remember` appends the post to the workflow's static data: title, source URL, type, text, score, tweet id. The next run reads that list in two places — to drop candidate URLs it already used, and to reject a new post whose wording overlaps an old one by more than 50%.

It also stores `lastType`, and the prompt is told which type was used last, so the account rotates between tool discoveries, analyses, lessons and tutorials instead of posting the same shape of post forever.

Memory is workflow-scoped. Re-importing the JSON resets it. For history that survives re-imports, see [durable memory](docs/CUSTOMIZATION.md#durable-memory).

## What you see after a run

`Draft Only` and `Record + Remember` both emit a single flat object, so the execution log doubles as a daily report:

```json
{
  "status": "draft-only",
  "wouldPublish": true,
  "text": "acme/agentkit open sourced their agent primitives: tool calling, retries and tracing, about 200 lines each. ...",
  "chars": 275,
  "type": "github-repo",
  "topic": "agentkit primitives",
  "source": "https://github.com/acme/agentkit",
  "scores": { "useful": 9, "accurate": 9, "understandable": 9, "practical": 9, "attention": 8 },
  "averageScore": 8.8,
  "factRisk": "low",
  "selfCritique": "Could name one concrete primitive earlier.",
  "candidatesConsidered": 28
}
```

A fuller example, including the skip path, is in [`examples/`](examples/draft-output.json).

## Repository layout

```text
.
├── workflows/
│   └── x-tweet-ai-agent.json    # the artifact — import this into n8n
├── workflow-source/             # readable sources for every Code node
│   ├── build.js                 # assembles the JSON, deterministic node ids
│   ├── persona.md               # the creator's voice and refusal rules
│   ├── config.js                # all tunable settings
│   ├── normalize.js             # merge, rank, de-duplicate
│   ├── build-request.js         # persona + candidates + rotation → payload
│   ├── parse.js                 # parse, validate, trim, gate
│   ├── record.js                # write to memory after a publish
│   ├── draft.js                 # dry-run output
│   └── log-skip.js              # reject output
├── scripts/
│   ├── validate-workflow.js     # graph, syntax and behaviour tests
│   └── check-drift.js           # artifact must match its sources
├── docs/
│   ├── SETUP.md                 # credentials, step by step
│   ├── ARCHITECTURE.md          # data flow and design decisions
│   └── CUSTOMIZATION.md         # own voice, own sources, own cadence
├── examples/
│   └── draft-output.json
└── .github/workflows/validate.yml
```

The JSON is generated, not hand-edited. If you change a Code node inside n8n, copy it back into `workflow-source/` before committing, or the next build will overwrite it.

```bash
npm run build   # regenerate workflows/x-tweet-ai-agent.json
npm test        # 31 checks: graph, syntax, behaviour
npm run check   # fail if the artifact drifted from its sources
```

No dependencies to install. Node 18+.

## Honest limitations

- **One post a day, one tweet.** No threads, no replies, no images. Threading needs sequential reply ids and turns a reliable workflow into a fragile one.
- **The scores are self-scores.** A model's 9 is not a calibrated 9. The deterministic checks — banned phrases, overlap, length, source URL — are what actually keep quality up. The scores are a filter, not a measurement.
- **No feedback loop.** It never looks at impressions or likes and does not learn from them. Optimising for those is how accounts turn into slop.
- **Static-data memory.** Durable, but local to the workflow and lost on re-import.
- **Feeds break.** RSS URLs and HTML structure change without notice. Failures are contained, but a silent feed is still a silent feed; watch `candidatesConsidered` in the daily output.
- **English by default.** The `language` key works, but the persona's style rules are written in English and some of them do not translate cleanly.

## Documentation

| Document | Contents |
| --- | --- |
| [docs/SETUP.md](docs/SETUP.md) | X developer app, OAuth 1.0a keys, LLM providers, first run, troubleshooting |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Node contracts, the model's JSON contract, why each decision was made |
| [docs/CUSTOMIZATION.md](docs/CUSTOMIZATION.md) | Change the voice, add sources, swap models, durable memory, approval flow |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Build → test → PR |
| [workflow-source/persona.md](workflow-source/persona.md) | The actual personality prompt |

## Roadmap

- [ ] Optional thread mode (2–3 tweets, explicit reply chaining)
- [ ] Durable memory via Google Sheets or Postgres
- [ ] Human approval step over Telegram before publishing
- [ ] Source adapters: `llama.cpp` releases, PyPI trending, HF papers
- [ ] Weekly recap post built from the memory log
- [ ] Per-source kill switch when a feed silently returns nothing

## Cost

One LLM call per day, roughly 4k tokens in and 500 out. On a mid-tier hosted model that is cents per month; on a local model it is zero. The X free tier allows 500 posts per month, and this workflow posts at most 30.

## License

[MIT](LICENSE) © Tarun

The persona is opinionated on purpose. Fork it, replace the voice, keep the gate.
