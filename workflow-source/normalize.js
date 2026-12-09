// ─────────────────────────────────────────────────────────────
// Merge every source into one clean, de-duplicated candidate list.
// Sources land here concatenated in input order, so we identify
// each item by its shape instead of by connection order.
// ─────────────────────────────────────────────────────────────
const cfg = $('Config').first().json;
const store = $getWorkflowStaticData('global');
const memory = Array.isArray(store.posted) ? store.posted : [];

const STOP = new Set(
  ('the a an and or of for to in on with your you our how what why is are be been this that from as at by it its ' +
    'new now can using use used via about into over more most all not but if then than so we they their them he she ' +
    'i my me will would could should just also only very much make makes made get gets got one two').split(' '),
);

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/&[a-z]+;/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const toks = (s) => new Set(norm(s).split(' ').filter((w) => w.length > 2 && !STOP.has(w)));

const jaccard = (a, b) => {
  if (!a.size || !b.size) return 0;
  let hit = 0;
  for (const w of a) if (b.has(w)) hit++;
  return hit / (a.size + b.size - hit);
};

const memUrls = new Set(
  memory.map((m) => String(m.url || '').replace(/[#?].*$/, '').replace(/\/$/, '')).filter(Boolean),
);
const memToks = memory.map((m) => toks((m.title || '') + ' ' + (m.text || '')));

const buckets = { 'hacker-news': [], github: [], research: [], security: [] };
const seenTitles = new Set();

function consider(c) {
  if (!c.title || !c.url) return;
  const title = String(c.title).replace(/\s+/g, ' ').trim().slice(0, 160);
  if (title.length < 12) return;
  if (/^(who is hiring|ask hn: who)/i.test(title)) return;
  if (/hiring|salary|freelance/i.test(title)) return;

  const key = norm(title);
  if (seenTitles.has(key)) return;
  seenTitles.add(key);

  if (memUrls.has(String(c.url).replace(/[#?].*$/, '').replace(/\/$/, ''))) return;

  const t = toks(title + ' ' + (c.summary || ''));
  if (memToks.some((m) => jaccard(t, m) > 0.55)) return;

  const bucket = buckets[c.source] || buckets.security;
  bucket.push({
    source: c.source,
    title,
    url: String(c.url),
    signal: Number(c.signal || 0),
    summary: String(c.summary || '').replace(/\s+/g, ' ').trim().slice(0, 320),
    score: Number((c.score || 0).toFixed(2)),
  });
}

for (const item of $input.all()) {
  const j = (item && item.json) || {};

  // GitHub search result
  if (j.full_name && j.html_url) {
    const stars = Number(j.stargazers_count || 0);
    consider({
      source: 'github',
      title: `${j.full_name} — ${String(j.description || 'no description').slice(0, 120)}`,
      url: j.html_url,
      signal: stars,
      summary: [
        j.description,
        j.language ? `lang: ${j.language}` : '',
        Array.isArray(j.topics) ? `topics: ${j.topics.slice(0, 5).join(', ')}` : '',
        `stars: ${stars}, forks: ${Number(j.forks_count || 0)}`,
      ]
        .filter(Boolean)
        .join(' | '),
      score: Math.min(10, Math.log10(1 + stars) * 5.2),
    });
    continue;
  }

  // Hacker News (Algolia) hit
  if (j.objectID && j.title) {
    const pts = Number(j.points || 0);
    const cmts = Number(j.num_comments || 0);
    consider({
      source: 'hacker-news',
      title: j.title,
      url: j.url || j.story_url || `https://news.ycombinator.com/item?id=${j.objectID}`,
      signal: pts,
      summary: `HN points ${pts}, ${cmts} comments${j.author ? `, by ${j.author}` : ''}`,
      score: Math.min(10, pts / 45 + cmts / 160),
    });
    continue;
  }

  // RSS / Atom entry
  if (j.link && j.title) {
    const when = new Date(j.isoDate || j.pubDate || Date.now()).getTime();
    const ageDays = Math.max(0, (Date.now() - when) / 864e5);
    const summary = String(j.contentSnippet || j.content || '')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&[a-z]+;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 300);
    const isResearch = /arxiv|research|paper/i.test(`${j.link} ${j.title}`);
    consider({
      source: isResearch ? 'research' : 'security',
      title: j.title,
      url: j.link,
      signal: 0,
      summary,
      score: Math.max(0, 9.5 - ageDays * 1.5),
    });
  }
}

// Keep the list balanced: no single source may dominate the prompt.
const perSource = Math.max(4, Math.ceil(cfg.candidatesForLLM / 4));
const picked = [];
for (const key of Object.keys(buckets)) {
  buckets[key].sort((a, b) => b.score - a.score);
  picked.push(...buckets[key].slice(0, perSource));
}
picked.sort((a, b) => b.score - a.score);

const finalList = picked.slice(0, cfg.candidatesForLLM);

if (!finalList.length) {
  return [{ json: { empty: true, sourceCounts: {}, note: 'no candidates survived filtering' } }];
}

return finalList.map((c, i) => ({ json: { ...c, rank: i + 1 } }));
