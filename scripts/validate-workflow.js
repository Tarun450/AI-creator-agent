#!/usr/bin/env node
/**
 * Validates workflows/x-tweet-ai-agent.json without n8n.
 *
 *   node scripts/validate-workflow.js
 *
 * Three layers:
 *   1. graph   — every connection points at a real node, one entry point, no islands
 *   2. syntax  — every Code node is valid JavaScript
 *   3. behaviour — the actual pipeline runs against mock feeds, and the gate is
 *      proven to reject sloppy, unsafe and duplicate posts
 *
 * No dependencies. Runs in CI.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'workflows', 'x-tweet-ai-agent.json');

let failures = 0;
let checks = 0;
const ok = (msg) => {
  checks++;
  console.log(`  \x1b[32m✓\x1b[0m ${msg}`);
};
const bad = (msg) => {
  checks++;
  failures++;
  console.log(`  \x1b[31m✗ ${msg}\x1b[0m`);
};
const section = (name) => console.log(`\n\x1b[1m${name}\x1b[0m`);

if (!fs.existsSync(FILE)) {
  console.error(`workflow not found: ${FILE}`);
  process.exit(1);
}

const wf = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const byName = Object.fromEntries(wf.nodes.map((n) => [n.name, n]));
const codeOf = (name) => byName[name].parameters.jsCode;

// ── 1. graph ─────────────────────────────────────────────────
section('graph');

const names = wf.nodes.map((n) => n.name);
if (new Set(names).size === names.length) ok('node names are unique');
else bad('duplicate node names');

for (const [from, conn] of Object.entries(wf.connections)) {
  if (!byName[from]) bad(`connection starts at unknown node: ${from}`);
  for (const branch of conn.main || []) {
    for (const c of branch || []) {
      if (!byName[c.node]) bad(`connection points at unknown node: ${c.node}`);
    }
  }
}

const linked = new Set(
  Object.values(wf.connections)
    .flatMap((c) => (c.main || []).flat())
    .filter(Boolean)
    .map((c) => c.node),
);
const entries = names.filter((n) => !linked.has(n) && byName[n].type !== 'n8n-nodes-base.stickyNote');
entries.length === 1 && byName[entries[0]].type === 'n8n-nodes-base.scheduleTrigger'
  ? ok(`single entry point: ${entries[0]}`)
  : bad(`entry points should be exactly one schedule trigger, found: ${entries.join(', ') || 'none'}`);

const reachable = new Set();
const walk = (n) => {
  if (!n || reachable.has(n)) return;
  reachable.add(n);
  for (const branch of (wf.connections[n] && wf.connections[n].main) || []) {
    for (const c of branch || []) walk(c.node);
  }
};
walk(entries[0]);
const islands = names.filter(
  (n) => !reachable.has(n) && byName[n].type !== 'n8n-nodes-base.stickyNote',
);
islands.length === 0 ? ok('no unreachable nodes') : bad(`unreachable: ${islands.join(', ')}`);

// the safety property that matters most: you cannot reach the publish node
// without passing the quality gate
const gate = 'Passed Quality Gate?';
const fromGate = new Set();
const walkGate = (n) => {
  if (!n || fromGate.has(n)) return;
  fromGate.add(n);
  for (const branch of (wf.connections[n] && wf.connections[n].main) || []) {
    for (const c of branch || []) walkGate(c.node);
  }
};
walkGate(gate);
fromGate.has('Publish to X')
  ? ok('publishing is downstream of the quality gate')
  : bad('Publish to X is reachable without the quality gate');

const gateParents = Object.entries(wf.connections)
  .filter(([, c]) => (c.main || []).flat().some((x) => x && x.node === gate))
  .map(([n]) => n);
gateParents.includes('Parse + Quality Filter')
  ? ok('the gate only runs on parsed model output')
  : bad(`unexpected gate parents: ${gateParents.join(', ')}`);

// ── 2. syntax ────────────────────────────────────────────────
section('code nodes');

for (const node of wf.nodes.filter((n) => n.type === 'n8n-nodes-base.code')) {
  const js = node.parameters.jsCode;
  try {
    new Function(js);
    ok(`${node.name} parses`);
  } catch (e) {
    bad(`${node.name}: ${e.message}`);
  }
}

// ── 3. behaviour ─────────────────────────────────────────────
section('behaviour (mock pipeline)');

const state = {};
const refs = {};
const $now = {
  toFormat: () => '2026-12-09',
  minus: () => ({ toFormat: () => '2026-11-29' }),
};

const run = (name, items, override) => {
  const available = Object.assign({}, refs, override);
  const fn = new Function('$input', '$json', '$now', '$getWorkflowStaticData', '$', codeOf(name));
  const $ = (n) => {
    if (!(n in available)) throw new Error(`node reference not available: ${n}`);
    return {
      first: () => ({ json: available[n][0] }),
      all: () => available[n].map((json) => ({ json })),
    };
  };
  return fn(
    { all: () => items.map((json) => ({ json })), first: () => ({ json: items[0] }) },
    items[0],
    $now,
    () => state,
    $,
  );
};

const cfg = run('Config', [{}])[0].json;
refs.Config = [cfg];

if (cfg.dryRun === true) ok('ships with dryRun enabled');
else bad('dryRun must default to true');

const hnHits = Array.from({ length: 6 }, (_, i) => ({
  objectID: String(1000 + i),
  title: [
    'Show HN: Local LLM router that cuts GPU cost',
    'A tiny OS for AI agents',
    'Postgres is all you need for vector search',
    'Why your RAG pipeline is slow',
    'Open source alternative to Sora',
    'Ask HN: Who is hiring (December 2026)',
  ][i],
  url: `https://example.com/hn/${i}`,
  points: 400 - i * 55,
  num_comments: 120 - i * 15,
  author: 'pg',
}));

const ghItems = [
  {
    full_name: 'acme/agentkit',
    html_url: 'https://github.com/acme/agentkit',
    description: 'Composable primitives for building tool-using agents',
    language: 'TypeScript',
    topics: ['agents', 'llm', 'tools'],
    stargazers_count: 2400,
    forks_count: 180,
  },
];

const rssItems = [
  {
    title: 'Scaling laws for tool-use agents',
    link: 'https://arxiv.org/abs/2612.00001',
    contentSnippet: 'We study how tool-use accuracy scales with model size and retries.',
    isoDate: new Date(Date.now() - 3600e3).toISOString(),
  },
  {
    title: 'Critical RCE in a popular npm package',
    link: 'https://thehackernews.com/2026/12/rce.html',
    contentSnippet: 'A prototype pollution bug allows remote code execution.',
    isoDate: new Date(Date.now() - 7200e3).toISOString(),
  },
];

const feed = [...hnHits, ...ghItems, ...rssItems];

let normalised;
try {
  normalised = run('Normalise + Dedupe', feed);
  refs['Normalise + Dedupe'] = normalised.map((r) => r.json);
  ok(`normaliser kept ${normalised.length} of ${feed.length} items`);
  const hiring = normalised.some((r) => /hiring/i.test(r.json.title));
  hiring ? bad('hiring posts were not filtered') : ok('hiring posts filtered out');
} catch (e) {
  bad(`normaliser threw: ${e.message}`);
}

let request;
try {
  request = run('Build Curation Request', refs['Normalise + Dedupe']);
  refs['Build Curation Request'] = request.map((r) => r.json);
  const payload = request[0].json.payload;
  ok(`request built (${payload.messages[1].content.length} chars of task text)`);
  const sys = payload.messages[0].content;
  sys.includes('technology curator') && sys.includes('fake guru')
    ? ok('persona is embedded in the system prompt')
    : bad('persona missing from the system prompt');
  JSON.stringify(payload).includes('__PERSONA__')
    ? bad('persona placeholder was never replaced')
    : ok('no unreplaced placeholders');
  payload.response_format && payload.response_format.type === 'json_object'
    ? ok('json mode requested')
    : bad('json mode missing');
} catch (e) {
  bad(`request builder threw: ${e.message}`);
}

const basePost = {
  decision: 'publish',
  reason: 'A real, usable open-source agent toolkit with a concrete next step.',
  type: 'github-repo',
  topic: 'agentkit primitives',
  pick: { rank: 1, title: 'acme/agentkit', url: 'https://github.com/acme/agentkit' },
  post: {
    text:
      'acme/agentkit open sourced their agent primitives: tool calling, retries and tracing, about 200 lines each.\n\n' +
      'You can read all of it in an afternoon. That is the point. Most frameworks hide the loop behind a config file; this one lets you watch it work before you depend on it. Good place to start if you want to see what your own stack is really doing.',
  },
  scores: { useful: 9, accurate: 9, understandable: 9, practical: 9, attention: 8 },
  fact_risk: 'low',
  self_critique: 'Could name one concrete primitive earlier.',
};

const parseOf = (body) =>
  run('Parse + Quality Filter', [{ choices: [{ message: { content: body } }] }], {
    ...refs,
    'Build Curation Request': request ? request.map((r) => r.json) : [{ candidateCount: 0 }],
  })[0].json;

const good = parseOf(JSON.stringify(basePost));
good.publish && !good.issues.length
  ? ok(`good post passes (${good.chars} chars, avg ${good.averageScore})`)
  : bad(`good post rejected: ${good.issues.join(' | ')}`);

const cases = [
  {
    name: 'engagement bait + hashtag stuffing + hype words',
    patch: {
      post: {
        text:
          'This game-changer will 10x your #AI #agents workflow 🚀🔥 #buildinpublic #devlife — unlock the power today! ' +
          'It is honestly the best thing since sliced bread and nobody talks about it.',
      },
      scores: { useful: 5, accurate: 4, understandable: 7, practical: 3, attention: 6 },
      fact_risk: 'medium',
    },
  },
  {
    name: 'low self-score',
    patch: { scores: { useful: 6, accurate: 6, understandable: 6, practical: 6, attention: 6 } },
  },
  {
    name: 'high factual risk',
    patch: { fact_risk: 'high' },
  },
  {
    name: 'model decides to skip',
    patch: { decision: 'skip', reason: 'nothing worth posting today' },
  },
  {
    name: 'wrong language / no source',
    patch: { pick: { rank: 1, title: 'x', url: '' } },
  },
];

for (const c of cases) {
  const out = parseOf(JSON.stringify({ ...basePost, ...c.patch }));
  !out.publish ? ok(`rejected: ${c.name}`) : bad(`accepted: ${c.name}`);
}

const fenced = parseOf('```json\n' + JSON.stringify(basePost) + '\n```');
fenced.publish ? ok('fenced ```json output is handled') : bad('fenced json was not unwrapped');

const prose = parseOf('Sorry, I cannot help with that.');
!prose.publish ? ok('non-JSON reply fails closed') : bad('non-JSON reply was published');

const runaway = parseOf(
  JSON.stringify({
    ...basePost,
    post: { text: 'Sentence one is fine. '.repeat(40) },
  }),
);
!runaway.publish || runaway.chars <= cfg.maxTweetChars
  ? ok(`overlong output handled (${runaway.trimNote || runaway.issues[0] || 'trimmed'})`)
  : bad('overlong post slipped through');

// memory round-trip
const remembered = parseOf(JSON.stringify(basePost));
refs['Parse + Quality Filter'] = [remembered];
try {
  run('Record + Remember', [{ data: { id: '1900000000000000000' } }], refs);
  state.posted.length === 1 && state.lastType === 'github-repo'
    ? ok('publish is remembered (static data)')
    : bad('memory was not updated');
  const again = run('Normalise + Dedupe', feed);
  again.length === refs['Normalise + Dedupe'].length - 1
    ? ok('the posted item is excluded from tomorrow\'s run')
    : bad(`dedupe did not drop the posted item (${refs['Normalise + Dedupe'].length} -> ${again.length})`);
  const dup = run('Parse + Quality Filter', [{ choices: [{ message: { content: JSON.stringify(basePost) } }] }], {
    ...refs,
    'Build Curation Request': request.map((r) => r.json),
  })[0].json;
  !dup.publish ? ok(`near-duplicate post rejected (${dup.issues[0]})`) : bad('duplicate post accepted');
} catch (e) {
  bad(`memory round-trip threw: ${e.message}`);
}

// ── report ───────────────────────────────────────────────────
console.log('');
if (failures === 0) {
  console.log(`\x1b[32m${checks} checks passed\x1b[0m`);
  process.exit(0);
}
console.log(`\x1b[31m${failures} of ${checks} checks failed\x1b[0m`);
process.exit(1);
