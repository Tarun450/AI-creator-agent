// ─────────────────────────────────────────────────────────────
// Build the curation request: persona + rules + today's candidates.
// Nothing is called here, we only assemble the payload.
// ─────────────────────────────────────────────────────────────
const cfg = $('Config').first().json;
const store = $getWorkflowStaticData('global');

const PERSONA = __PERSONA__;

const items = $input.all().map((i) => i.json).filter((c) => c && c.url);
const memory = (Array.isArray(store.posted) ? store.posted : []).slice(-12);
const lastType = store.lastType || null;

const candidateBlock = items.length
  ? items
      .map(
        (c, i) =>
          `[${i + 1}] source: ${c.source} | signal: ${c.signal}\n` +
          `title: ${c.title}\n` +
          `url: ${c.url}\n` +
          (c.summary ? `context: ${c.summary}` : ''),
      )
      .join('\n\n')
  : '(the candidate list is empty today)';

const memoryBlock = memory.length
  ? memory
      .map((m, i) => `${i + 1}. [${m.type || 'post'}] ${m.title || ''} — ${String(m.text || '').slice(0, 140)}`)
      .join('\n')
  : '(no posts yet, this would be the first one)';

const task = `TODAY: ${$now.toFormat('yyyy-LL-dd')}
YOUR HANDLE: ${cfg.handle}
LANGUAGE: ${cfg.language}

RECENTLY PUBLISHED (do not repeat these tools, angles, hooks or sentence shapes):
${memoryBlock}

ROTATION: your previous post type was "${lastType || 'none'}". Choose a different content type this time.
ALLOWED CONTENT TYPES: ${cfg.allowedTypes.join(', ')}

CANDIDATES
${candidateBlock}

YOUR JOB
1. Read the candidates. Pick at most one that would genuinely help a developer, AI learner, security person or builder.
2. If nothing clears the bar, return decision "skip". That is a valid and respected outcome.
3. Write ONE X post, at most ${cfg.maxTweetChars} characters — that is a hard limit, count them. Aim for 200-240.
   - Lead with the concrete thing, not with a hook formula.
   - Explain what it is and why it matters in plain words, then give one practical next step or a sharp tradeoff.
   - If you mention a number, it must come from the supplied context. Never invent benchmarks, dates, prices or quotes.
   - No hashtags unless truly natural. No emoji unless it adds meaning.
   - The post must make sense to someone who has never heard of the tool.
   - Optionally the post may reference the single chosen URL, but do not stuff multiple links in.
4. Score yourself honestly on each criterion, 1-10. Low scores are useful, inflated scores are not.

Return ONLY valid JSON, no markdown, no commentary, exactly this shape:
{
  "decision": "publish" or "skip",
  "reason": "one sentence explaining the decision",
  "type": "one of the allowed content types",
  "topic": "3-6 word label for this post",
  "pick": { "rank": 1, "title": "title of the chosen candidate", "url": "its url" },
  "post": { "text": "the exact post text" },
  "scores": { "useful": 1-10, "accurate": 1-10, "understandable": 1-10, "practical": 1-10, "attention": 1-10 },
  "fact_risk": "low" or "medium" or "high",
  "self_critique": "one sentence on the weakest part of this post"
}`;

const payload = {
  model: cfg.model,
  temperature: cfg.temperature,
  max_tokens: cfg.maxTokens,
  messages: [
    { role: 'system', content: PERSONA },
    { role: 'user', content: task },
  ],
};

if (cfg.jsonMode) payload.response_format = { type: 'json_object' };

return [
  {
    json: {
      endpoint: cfg.endpoint,
      candidateCount: items.length,
      lastType,
      payload,
    },
  },
];
