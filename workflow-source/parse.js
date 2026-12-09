// ─────────────────────────────────────────────────────────────
// Parse the model output, then run the Quality Filter.
// Everything here is deterministic: no model can bypass these rules.
// ─────────────────────────────────────────────────────────────
const cfg = $('Config').first().json;
const store = $getWorkflowStaticData('global');
const res = $input.first().json || {};

// ── 1. dig the text out of the response ──
let content =
  res.choices && res.choices[0] && res.choices[0].message
    ? res.choices[0].message.content
    : res.content || res.text || res.response || '';
if (Array.isArray(content)) content = content.map((p) => p.text || '').join('');
let raw = String(content).trim();
raw = raw.replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim();

let data = null;
const issues = [];
const start = raw.indexOf('{');
const end = raw.lastIndexOf('}');
if (start === -1 || end <= start) {
  issues.push('model did not return a JSON object');
} else {
  try {
    data = JSON.parse(raw.slice(start, end + 1));
  } catch (e) {
    issues.push('JSON parse error: ' + e.message);
  }
}
if (!data || typeof data !== 'object') data = {};

// ── 2. normalise fields ──
const scores = data.scores && typeof data.scores === 'object' ? data.scores : {};
const criteria = ['useful', 'accurate', 'understandable', 'practical', 'attention'];
const clean = {};
for (const k of criteria) clean[k] = Math.max(0, Math.min(10, Number(scores[k]) || 0));
const avg = criteria.reduce((s, k) => s + clean[k], 0) / criteria.length;

const post = data.post && typeof data.post === 'object' ? data.post : {};
let text = String(post.text || data.text || '')
  .replace(/\r/g, '')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

const type = cfg.allowedTypes.includes(data.type) ? data.type : 'analysis';
const decision = String(data.decision || 'skip').toLowerCase();
const pick = data.pick && typeof data.pick === 'object' ? data.pick : {};
const factRisk = String(data.fact_risk || 'high').toLowerCase();

// ── 2b. if the model overshot the limit, cut on a sentence boundary
// instead of throwing away a good post. Anything beyond 1.6x is a red flag.
let trimNote = null;
if (text.length > cfg.maxTweetChars) {
  const original = text.length;
  if (original <= Math.round(cfg.maxTweetChars * 1.6)) {
    let cut = -1;
    for (const sep of ['. ', '? ', '! ', '\n\n', '\n']) {
      const i = text.lastIndexOf(sep, cfg.maxTweetChars);
      if (i > cut) cut = i + 1;
    }
    if (cut < 120) {
      for (const sep of ['; ', ' — ', ' - ', ', ']) {
        const i = text.lastIndexOf(sep, cfg.maxTweetChars);
        if (i > cut) cut = i;
      }
    }
    if (cut < 120) cut = text.lastIndexOf(' ', cfg.maxTweetChars);
    cut = Math.min(cut, cfg.maxTweetChars);
    if (cut >= 120) {
      const trimmed = text.slice(0, cut).trim();
      if (trimmed.length >= 120 && trimmed.length <= cfg.maxTweetChars) {
        text = trimmed;
        trimNote = `trimmed ${original} -> ${text.length} chars on a sentence boundary`;
      }
    }
  }
}

// ── 3. hard gates ──
if (!text) issues.push('empty post text');
if (text.length < 90) issues.push(`post too thin (${text.length} chars)`);
if (text.length > cfg.maxTweetChars) issues.push(`post too long (${text.length}/${cfg.maxTweetChars} chars)`);
if (decision !== 'publish') issues.push(`model declined: ${data.reason || 'no reason given'}`);
if (factRisk === 'high') issues.push('model flagged high factual risk');
if (factRisk === 'medium') issues.push('model flagged medium factual risk (verify the claim by hand)');
if (!pick.url) issues.push('no source url attached');

const lowCriteria = criteria.filter((k) => clean[k] < cfg.minPerCriterion);
if (lowCriteria.length) issues.push(`weak on: ${lowCriteria.join(', ')}`);
if (avg < cfg.minAverageScore) issues.push(`average score ${avg.toFixed(1)} < ${cfg.minAverageScore}`);

const lower = text.toLowerCase();
const banned = (cfg.bannedPhrases || []).filter((p) => p && lower.includes(String(p).toLowerCase()));
if (banned.length) issues.push(`banned phrasing: ${banned.join(', ')}`);
if ((text.match(/#\w+/g) || []).length > 1) issues.push('more than one hashtag');
if ((text.match(/(https?:\/\/[^\s]+)/g) || []).length > 1) issues.push('more than one link');
if ((text.match(/@\w+/g) || []).length > 1) issues.push('more than one @mention');

// ── 4. duplicate guard against everything already published ──
const memToks = (Array.isArray(store.posted) ? store.posted : []).slice(-60).map((m) =>
  new Set(
    String((m.title || '') + ' ' + (m.text || ''))
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 3),
  ),
);
const newToks = new Set(
  String(text + ' ' + (pick.title || ''))
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3),
);
let worstDup = 0;
for (const m of memToks) {
  if (!m.size || !newToks.size) continue;
  let hit = 0;
  for (const w of newToks) if (m.has(w)) hit++;
  worstDup = Math.max(worstDup, hit / (m.size + newToks.size - hit));
}
if (worstDup > 0.5) issues.push(`too similar to a recent post (${(worstDup * 100).toFixed(0)}% overlap)`);

const publish = issues.length === 0;

return [
  {
    json: {
      publish,
      issues,
      decision,
      type,
      topic: String(data.topic || pick.title || '').slice(0, 80),
      text,
      chars: text.length,
      pick: {
        title: String(pick.title || '').slice(0, 160),
        url: String(pick.url || ''),
        rank: Number(pick.rank) || null,
      },
      scores: clean,
      averageScore: Number(avg.toFixed(2)),
      factRisk,
      reason: String(data.reason || '').slice(0, 280),
      selfCritique: String(data.self_critique || '').slice(0, 280),
      candidatesConsidered: $('Build Curation Request').first().json.candidateCount,
      trimNote,
      generatedAt: new Date().toISOString(),
    },
  },
];
