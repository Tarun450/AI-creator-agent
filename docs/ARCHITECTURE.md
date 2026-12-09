# Architecture

Twenty-one nodes, seven of them code. This document explains what each one promises, what the model is contractually required to return, and why the pipeline is shaped this way.

## Node contracts

| # | Node | Type | In | Out |
| --- | --- | --- | --- | --- |
| 1 | `Daily Trigger` | Schedule | — | empty item, daily at 13:00 |
| 2 | `Config` | Code | 1 item | 1 item: every tunable setting |
| 3 | `Source: Hacker News` | HTTP | 1 item | 30 Algolia hits |
| 4 | `Source: GitHub (new + starred)` | HTTP | 1 item | ≤25 repos created in the last 10 days |
| 5 | `Source: arXiv cs.AI` | RSS | 1 item | N Atom entries |
| 6 | `Source: Security News` | RSS | 1 item | N RSS entries |
| 7 | `Normalise + Dedupe` | Code | all items from 3–6, concatenated | ≤`candidatesForLLM` ranked candidates |
| 8 | `Build Curation Request` | Code | candidates | 1 item: `{ endpoint, payload, candidateCount }` |
| 9 | `Curate (LLM)` | HTTP | 1 item | raw provider response |
| 10 | `Parse + Quality Filter` | Code | raw response | 1 verdict item (`publish`, `issues`, text, scores) |
| 11 | `Passed Quality Gate?` | IF | verdict | true → 12, false → 15 |
| 12 | `Dry Run?` | IF | verdict | true → 13, false → 14 |
| 13 | `Draft Only` | Code | verdict | draft report, nothing published |
| 14 | `Publish to X` | HTTP | verdict | X API response (`{ data: { id } }`) |
| 15 | `Log Skip` | Code | verdict | reject report with reasons |
| 16 | `Record + Remember` | Code | X response | publish report, memory updated |
| 17 | `Notify (optional)` | NoOp, disabled | either report | pass-through |

Four sticky notes sit on the canvas and carry no data.

## Why four sources share one input

`Normalise + Dedupe` has four incoming connections on input 0. n8n waits for all parents, concatenates their items, and runs the node once. That removes the need for a Merge node and keeps the canvas flat: adding a fifth source is one connection, not a rewire.

The tradeoff is that item order is not guaranteed, so the normaliser identifies sources **by shape**, not by position:

| Shape | Detected by | Treated as |
| --- | --- | --- |
| GitHub search result | `full_name` + `html_url` | repo candidate, signal = stars |
| Algolia hit | `objectID` + `title` | news candidate, signal = points + comments |
| RSS/Atom entry | `link` + `title` | feed candidate, signal = recency |
| Anything else | — | ignored |

This is also why a new source needs no code: if it produces one of those three shapes, it flows straight through. If it produces something new, add one branch to the normaliser.

## Ranking

Each candidate gets a heuristic score, not a model score:

```text
Hacker News   min(10, points / 45 + comments / 160)
GitHub        min(10, log10(1 + stars) * 5.2)
RSS           max(0, 9.5 - age_in_days * 1.5)
```

Then the list is balanced: at most a quarter of the prompt may come from one source, so a busy HN day cannot crowd out arXiv. Duplicates are dropped by exact URL, by normalised title, and by Jaccard word overlap above 0.55 against anything already posted.

## The model's contract

One call, `response_format: json_object`, and this exact shape:

```json
{
  "decision": "publish | skip",
  "reason": "one sentence",
  "type": "one of Config.allowedTypes",
  "topic": "3-6 word label",
  "pick": { "rank": 1, "title": "...", "url": "..." },
  "post": { "text": "the post" },
  "scores": { "useful": 1, "accurate": 1, "understandable": 1, "practical": 1, "attention": 1 },
  "fact_risk": "low | medium | high",
  "self_critique": "one sentence"
}
```

The prompt also carries the last twelve posts and the previous content type, because the cheapest way to look like a bot is to repeat your own structure.

Everything after this point treats the model as untrusted input.

## Fail-closed parsing

`Parse + Quality Filter` is deliberately paranoid:

1. Dig the text out of `choices[0].message.content`, `content`, `text` or `response` — providers differ.
2. Strip ```` ```json ```` fences and any prose around the object by slicing between the first `{` and the last `}`.
3. `JSON.parse` inside a `try`. A parse failure is a reject, never a crash and never a publish.
4. Coerce every field: unknown `type` becomes `analysis`, missing scores become `0`, missing `fact_risk` becomes `high`.
5. Run the gates: scores, banned phrases, hashtag/link/mention counts, length, source URL, word overlap against memory.
6. `publish` is `issues.length === 0`. There is no override path, no "trust me" flag, and no way for the model to reach the publish node except through this function.

### The one leniency: length

If the post overshoots 275 characters but stays under 1.6× the limit, the parser cuts at the last sentence boundary (`.`, `?`, `!`, blank line), falls back to a clause boundary, then to a word boundary, and keeps the result only if it is still at least 120 characters. Anything beyond 1.6× is a reject — that means the model ignored the instructions, and the next thing it ignores might be "do not invent numbers".

The trim is recorded in `trimNote` so you can see it happened.

## Dry run placement

`Dry Run?` sits *after* the gate on purpose. You want to see real, gate-passing drafts during the trial period; routing dry-run traffic earlier would show you posts that would never have been published and teach you the wrong lesson about quality.

Dry run does not write to memory. If it did, your trial week would poison the first live week's rotation.

## Memory

`Record + Remember` writes to `$getWorkflowStaticData('global')`:

```js
store.posted = [{ at, tweetId, url, title, type, topic, text, score }, ...]
store.lastType = 'github-repo'
```

Read in two places: `Normalise + Dedupe` (drop known URLs and near-duplicates) and `Build Curation Request` (last twelve posts plus the previous type, for rotation).

Static data lives in n8n's database, keyed by workflow id. It survives restarts and executions, and it is wiped when the workflow is re-imported — a property that is convenient while testing and a limitation in production. `Record + Remember` is the single place to change if you want Postgres or Sheets instead.

## Failure isolation

| Failure | Behaviour |
| --- | --- |
| A feed is down | `onError: continueRegularOutput` — that source contributes nothing, the run continues |
| A feed is slow | 20s timeout, 2 retries, 3s apart |
| The LLM 5xx/timeouts | 2 retries, 5s apart, then the workflow fails loudly |
| The model replies with prose | reject, `Log Skip` records why |
| X rejects the post | retried twice, then fails; memory is not updated, so the item can be picked again tomorrow |
| Nothing clears the bar | `Log Skip`, one line, no post — the most common outcome and the cheapest |

Failing loudly on the LLM and the publish call is intentional. A silent failure there means the account quietly stops posting, which is a thing you want to notice.

## Determinism

- Node ids are derived from node names (`sha1`), so rebuilding produces byte-identical JSON and diffs stay readable.
- `scripts/check-drift.js` fails CI if the committed artifact does not match `workflow-source/`.
- `scripts/validate-workflow.js` proves the graph, the code and the gate's behaviour without n8n.

The workflow itself is *not* deterministic, and should not be: `temperature: 0.85` is doing real work. Variation between days is the difference between a creator and a template.
