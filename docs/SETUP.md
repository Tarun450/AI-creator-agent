# Setup

Everything here is done once. Budget ten minutes, most of it in the X developer portal.

## 1. Import the workflow

In n8n: **Workflows → ⋯ → Import from File** → select `workflows/x-tweet-ai-agent.json`.

Twenty-one nodes arrive, four of which are canvas notes. Nothing is connected to credentials yet, so `Curate (LLM)` and `Publish to X` will show a credential warning. That is expected.

## 2. Choose a model

Open the `Config` node. Two fields matter:

```js
endpoint: 'https://openrouter.ai/api/v1/chat/completions',
model: 'anthropic/claude-sonnet-4.5',
```

Any OpenAI-compatible endpoint works. Pick your row:

| Provider | `endpoint` | `model` example | `jsonMode` |
| --- | --- | --- | --- |
| OpenRouter | `https://openrouter.ai/api/v1/chat/completions` | `anthropic/claude-sonnet-4.5` | `true` |
| OpenAI | `https://api.openai.com/v1/chat/completions` | `gpt-4.1-mini` | `true` |
| Groq | `https://api.groq.com/openai/v1/chat/completions` | `llama-3.3-70b-versatile` | `true` |
| Ollama (same machine) | `http://localhost:11434/v1/chat/completions` | `qwen2.5:14b` | `false` |
| Ollama (n8n in Docker) | `http://host.docker.internal:11434/v1/chat/completions` | `qwen2.5:14b` | `false` |
| LM Studio | `http://localhost:1234/v1/chat/completions` | whatever is loaded | `false` |

Set `jsonMode: false` for local runtimes that reject `response_format`. The parser handles prose-wrapped and fenced JSON either way, but a model that ignores "return only JSON" will fail closed and post nothing.

## 3. LLM credential

Open `Curate (LLM)` → **Authentication** is already set to *Generic Credential Type → Header Auth*.

1. **Credential for Header Auth** → *Create new*.
2. **Name:** `Authorization`
3. **Value:** `Bearer sk-or-v1-...` (include the word `Bearer` and the space)
4. Save, then select it on the node.

For Ollama or LM Studio, the header is ignored. Create the credential anyway with any value (for example `Authorization: none`); the node needs one to run.

## 4. X credential

The workflow calls `POST https://api.x.com/2/tweets` with OAuth 1.0a user context. X requires an app with write permission and an access token generated *after* that permission is set. Getting this order wrong is the single most common failure.

### 4a. In the X developer portal

1. Go to [developer.x.com](https://developer.x.com) → **Projects & Apps** → your app.
2. **Settings → User authentication settings → Set up.**
3. **App permissions:** `Read and write`.
4. **Type of App:** `Web App, Automated App or Bot`.
5. **Callback URI:** `https://localhost` (unused by OAuth 1.0a, but the form requires it).
6. **Website URL:** anything valid.
7. Save.

### 4b. Generate keys

1. **Keys and tokens → API Key and Secret** — copy both. These are the consumer key and secret. They are shown once.
2. **Access Token and Secret → Generate.** If you generated these before setting *Read and write*, regenerate them now.

### 4c. In n8n

1. Open `Publish to X` → **Credential for X (Twitter) OAuth1 API** → *Create new*. The label varies slightly by n8n version; search for `OAuth1` in the credential list.
2. **Consumer Key** = API Key, **Consumer Secret** = API Key Secret.
3. **Access Token** and **Access Token Secret** from 4b.
4. **Signature Method:** `HMAC-SHA1`.
5. Save and select it on the node.

The credential does not need a browser sign-in flow. It signs each request directly.

## 5. First run

Keep `dryRun: true` and click **Execute workflow**.

A healthy run looks like:

| Node | What you should see |
| --- | --- |
| `Source: ...` | one item per feed, 25–60 items total |
| `Normalise + Dedupe` | 20–28 candidates, hiring posts removed |
| `Curate (LLM)` | one item, `choices[0].message.content` is JSON |
| `Parse + Quality Filter` | `publish: true`, `issues: []` |
| `Draft Only` | `status: "draft-only"`, `wouldPublish: true` |

If you get `Log Skip` instead, open it and read `issues`. They are written in plain English on purpose:

| Issue | What it usually means |
| --- | --- |
| `average score 7.6 < 8.4` | the model found the item mediocre. Let it skip, or add better sources |
| `weak on: practical` | the item is news, not something a reader can use |
| `model declined: ...` | the model agreed with the gate; read its reason |
| `too similar to a recent post` | the rotation is working |
| `banned phrasing: game-changer` | the model ignored the style rules; lower `temperature` to 0.7 |
| `model flagged medium factual risk` | verify the claim by hand before publishing |

Run it three or four days in a row before trusting it. You are checking two things: that the drafts sound like you, and that the skips are justified.

## 6. Go live

1. Set `dryRun: false` in `Config`.
2. **Save**, then toggle the workflow **Active**.
3. The trigger fires daily at 13:00 in the workflow timezone (`settings.timezone`, currently `UTC`).

To change the hour: open `Daily Trigger` → *Trigger at hour*. To change the timezone, use **Workflow settings → Timezone**.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `401 Unauthorized` from X | keys wrong, or tokens generated before write permission was set | regenerate the access token after confirming `Read and write` |
| `403 Forbidden` / `not permitted` | app is read-only | set `Read and write`, then regenerate tokens |
| `429` from GitHub | unauthenticated search rate limit | run less often, or add a GitHub token as a Header Auth credential on `Source: GitHub` |
| `429` from the LLM | provider rate limit | raise `waitBetweenTries`, or switch model |
| `model did not return a JSON object` | model ignored the format, or `jsonMode` is on for a model without support | set `jsonMode: false`; use a stronger model |
| `post too thin` / `post too long` | style drift | tighten `persona.md`; the parser already trims up to 1.6× the limit |
| Every day is a skip | thresholds too high, or sources too generic | read `Log Skip`, then adjust `minAverageScore` or add a source |
| `candidatesConsidered: 0` | all feeds failed | run each `Source:` node alone to see which one is down |
| Workflow posts twice | two active workflows, or a manual test with `dryRun: false` | check the *Active* tab before running manually |

## Where your data lives

- **Credentials** — n8n's encrypted credential store. Never in the workflow JSON.
- **Memory** (past posts) — workflow static data, in n8n's database. Cleared if you re-import the workflow.
- **Executions** — n8n's execution log, subject to your retention setting. Each execution holds the full prompt and response, which is handy for debugging and worth remembering if your prompts contain private URLs.
