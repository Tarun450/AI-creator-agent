# Customization

## Change the voice

The persona is [`workflow-source/persona.md`](persona.md). It is injected verbatim as the `system` message, and `docs` in the repo and the workflow always agree because `build.js` inlines the file.

1. Edit `workflow-source/persona.md`.
2. `npm run build`
3. Import the regenerated `workflows/x-tweet-ai-agent.json`, or paste the new text into the `Build Curation Request` node's `PERSONA` constant.

If you only want to nudge tone, edit the `## Hard anti-slop rules` section — it is the part the model actually obeys most reliably. If you rewrite the whole persona, keep these four properties or the gate will start fighting you:

- one explicit audience,
- an explicit refusal ("if nothing clears the bar, skip"),
- no engagement instructions at all,
- a plain-language style rule with concrete bans.

The gate and the persona must agree. A persona that says "be bold" plus a gate that bans hype words produces a permanently silent account, and you will blame the workflow.

## Change the thresholds

All in `Config`:

| Want | Change |
| --- | --- |
| Fewer, better posts | `minAverageScore: 9`, `minPerCriterion: 8` |
| More posts | `minAverageScore: 8`, `minPerCriterion: 6` |
| Longer posts | `maxTweetChars: 275` is already the X limit; keep the headroom |
| Stricter duplicates | the 0.5 overlap constant lives in `parse.js` (grep `worstDup`) |
| More candidates per run | `candidatesForLLM: 40` and raise `perSource` in `normalize.js` |

Then `npm test` — two checks assert the gate still rejects slop, and they will tell you if you have opened it too far.

## Change the cadence

`Daily Trigger` → *Trigger at hour*. The workflow timezone is in **Workflow settings → Timezone**, not in the trigger.

More than one post a day means more than one trigger and a real risk of overlap, because memory is only written when a post succeeds. If you want two posts a day, run the second one at a different hour and lean on the 50% overlap check — do not simply run the same trigger twice.

## Add a source

**If it already looks like GitHub, Algolia or RSS** — drop an RSS Feed Read or HTTP Request node on the canvas, connect it to `Normalise + Dedupe`, and set `onError: continue on regular output`. Done. The normaliser works by shape.

Good additions:

| Source | URL |
| --- | --- |
| PyPI new packages | `https://pypi.org/rss/packages.xml` |
| Hugging Face papers | `https://huggingface.co/papers` (HTTP + parse) |
| `llama.cpp` releases | `https://github.com/ggml-org/llama.cpp/releases.atom` |
| CISA advisories | `https://www.cisa.gov/cybersecurity-advisories/all.xml` |
| Lobsters | `https://lobste.rs/rss` |

**If it does not look like any of them**, add a branch to `normalize.js`:

```js
// Hugging Face papers, for example
if (j.paper && j.paper.id) {
  consider({
    source: 'research',
    title: j.paper.title,
    url: `https://huggingface.co/papers/${j.paper.id}`,
    signal: Number(j.paper.upvotes || 0),
    summary: j.paper.summary,
    score: Math.min(10, 4 + Number(j.paper.upvotes || 0) / 20),
  });
  continue;
}
```

`consider()` handles the dedupe, the hiring filter and the buckets for you.

Remove a source by deleting its connection. Do not delete the fetch node if you might want it back — set it to disabled.

## Durable memory

Static data is lost on re-import. Swap `Record + Remember` for a Google Sheets append, and read the sheet back in `Normalise + Dedupe`:

```js
// inside Normalise + Dedupe, replacing the static-data read
const sheet = $('Read Memory').all().map((i) => i.json);
const memory = sheet.filter((r) => r.url);
```

Practical shape:

1. Sheet with columns `at | tweetId | url | title | type | topic | text | score`.
2. `Read Memory` (Google Sheets → Get Many) between `Config` and the sources, so it is available via `$('Read Memory')`.
3. `Record + Remember` → Google Sheets → Append, plus the existing static-data write as a cache.
4. Trim the sheet monthly, or read only the last 300 rows.

## Human approval instead of autonomous posting

If you want a person in the loop, keep `dryRun: false` and insert a step between `Dry Run?` and `Publish to X`:

1. `Telegram → Send Message` with the draft, inline keyboard `Publish` / `Skip`.
2. `Wait → On webhook call` with a resume URL as the button callback.
3. `IF` on the returned callback data → `Publish to X`.

That turns a daily cron into an interruptible workflow. The cheaper version: keep `dryRun: true` and forward `Draft Only` to Telegram — you approve by copying the text, and the workflow never holds the posting keys.

## Multiple accounts

Duplicate the workflow once per account. Each copy has its own static-data memory (keyed by workflow id), its own credential, and its own persona file if you keep the repo layout. Do not share one workflow across handles by parameterising `Config` — memory and voice are per-account by design.

## Swap in a local model

```js
endpoint: 'http://host.docker.internal:11434/v1/chat/completions',
model: 'qwen2.5:14b',
jsonMode: false,
temperature: 0.7,
```

Local models fail the JSON contract more often. Two mitigations: lower `temperature`, and set `minAverageScore` to 8.6 — weak models tend to over-score themselves, so a higher bar counteracts it.

## Editing inside n8n

You can edit any Code node directly in the n8n editor and run it immediately. Just remember the repo convention: the JSON is an artifact of `workflow-source/`. If a change is worth keeping, copy the node's code back into the matching file and run `npm run build` before committing — otherwise the next build silently reverts it, and `npm run check` will fail in CI.
