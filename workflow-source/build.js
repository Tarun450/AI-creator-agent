#!/usr/bin/env node
/**
 * Builds workflows/x-tweet-ai-agent.json from the readable sources in this folder.
 *
 *   node workflow-source/build.js [output-path]
 *
 * Node ids are derived from node names, so rebuilding is deterministic and the
 * workflow diff stays readable in git.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const HERE = __dirname;
const DEFAULT_OUT = path.join(HERE, '..', 'workflows', 'x-tweet-ai-agent.json');
const OUT = process.argv[2] || DEFAULT_OUT;

const read = (file) => fs.readFileSync(path.join(HERE, file), 'utf8');
const persona = read('persona.md').trim();

const idFor = (name) => {
  const h = crypto.createHash('sha1').update(`x-tweet-ai-agent:${name}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
};

const code = (name, position, file, extra = {}) => ({
  parameters: { mode: 'runOnceForAllItems', jsCode: read(file) },
  id: idFor(name),
  name,
  type: 'n8n-nodes-base.code',
  typeVersion: 2,
  position,
  ...extra,
});

const note = (name, position, content, size, color) => ({
  parameters: { content: content.join('\n'), height: size[0], width: size[1], color },
  id: idFor(name),
  name,
  type: 'n8n-nodes-base.stickyNote',
  typeVersion: 1,
  position,
});

const nodes = [];
const connections = {};

// ── canvas notes ─────────────────────────────────────────────
nodes.push(
  note(
    'Read me first',
    [-1620, -40],
    [
      '## X Tweet AI Agent',
      'Daily tech curation on X, with a gate that can say no.',
      '',
      '**Pipeline**',
      '1. Daily trigger → load config',
      '2. Four sources fetched in parallel',
      '3. Normalise + de-duplicate against what was already posted',
      '4. One LLM call: pick the best item, write the post, self-score',
      '5. Hard quality gate (scores, banned phrases, length, overlap)',
      '6. Publish to X, or log the skip',
      '',
      '**Setup**',
      '1. Open **Config**: set `handle`, `model`, `endpoint`.',
      '2. Add a **Header Auth** credential to *Curate (LLM)*.',
      '3. Add an **X OAuth1 API** credential to *Publish to X*.',
      '4. Keep `dryRun: true`, run it a few times, read the drafts.',
      '5. Trust it? Set `dryRun: false` and activate.',
      '',
      'Full walkthrough: docs/SETUP.md',
    ],
    [700, 620],
    4,
  ),
  note(
    'Note: sources',
    [40, 700],
    [
      '### Sources',
      'Each fetch node feeds *Normalise + Dedupe*.',
      'The normaliser detects the item shape, so a new',
      'HTTP or RSS source only needs one connection.',
      '',
      'A dead feed will not kill the run:',
      'all sources continue on error.',
    ],
    [300, 380],
    5,
  ),
  note(
    'Note: gate',
    [860, 640],
    [
      '### Quality gate',
      'Publishes only when **all** are true:',
      '',
      '- decision = publish',
      '- every criterion ≥ `minPerCriterion`',
      '- average ≥ `minAverageScore`',
      '- no banned phrases or hashtag stuffing',
      '- within `maxTweetChars`',
      '- under 50% word overlap with recent posts',
      '- factual risk = low',
      '',
      'Tune in **Config**, never here.',
      'Posting nothing is a valid outcome.',
    ],
    [340, 400],
    3,
  ),
  note(
    'Note: dry run',
    [1760, 380],
    [
      '### Dry run',
      '`dryRun: true` stops one step before publishing.',
      'The draft appears in the execution output.',
    ],
    [200, 340],
    6,
  ),
);

// ── trigger + config ────────────────────────────────────────
nodes.push({
  parameters: {
    rule: { interval: [{ field: 'days', daysInterval: 1, triggerAtHour: 13, triggerAtMinute: 0 }] },
  },
  id: idFor('Daily Trigger'),
  name: 'Daily Trigger',
  type: 'n8n-nodes-base.scheduleTrigger',
  typeVersion: 1.2,
  position: [-960, 260],
});

nodes.push(code('Config', [-740, 260], 'config.js'));

connections['Daily Trigger'] = { main: [[{ node: 'Config', type: 'main', index: 0 }]] };

// ── sources ─────────────────────────────────────────────────
const sources = [
  {
    name: 'Source: Hacker News',
    type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4.2,
    position: [-460, 20],
    parameters: {
      url: 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=30',
      sendHeaders: true,
      headerParameters: { parameters: [{ name: 'Accept', value: 'application/json' }] },
      options: { timeout: 20000 },
    },
  },
  {
    name: 'Source: GitHub (new + starred)',
    type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4.2,
    position: [-460, 180],
    parameters: {
      url: "=https://api.github.com/search/repositories?q=created:%3E{{ $now.minus({ days: 10 }).toFormat('yyyy-LL-dd') }}+stars:%3E25&sort=stars&order=desc&per_page=25",
      sendHeaders: true,
      headerParameters: {
        parameters: [
          { name: 'Accept', value: 'application/vnd.github+json' },
          { name: 'User-Agent', value: 'x-tweet-ai-agent' },
        ],
      },
      options: { timeout: 20000 },
    },
  },
  {
    name: 'Source: arXiv cs.AI',
    type: 'n8n-nodes-base.rssFeedRead',
    typeVersion: 1.1,
    position: [-460, 340],
    parameters: { url: 'https://rss.arxiv.org/rss/cs.AI', options: {} },
  },
  {
    name: 'Source: Security News',
    type: 'n8n-nodes-base.rssFeedRead',
    typeVersion: 1.1,
    position: [-460, 500],
    parameters: { url: 'https://feeds.feedburner.com/TheHackersNews', options: {} },
  },
];

for (const s of sources) {
  nodes.push({
    parameters: s.parameters,
    id: idFor(s.name),
    name: s.name,
    type: s.type,
    typeVersion: s.typeVersion,
    position: s.position,
    retryOnFail: true,
    maxTries: 2,
    waitBetweenTries: 3000,
    onError: 'continueRegularOutput',
  });
  connections[s.name] = { main: [[{ node: 'Normalise + Dedupe', type: 'main', index: 0 }]] };
}

connections['Config'] = {
  main: [sources.map((s) => ({ node: s.name, type: 'main', index: 0 }))],
};

// ── transform + generate ────────────────────────────────────
nodes.push(code('Normalise + Dedupe', [-180, 260], 'normalize.js'));
nodes.push(
  code('Build Curation Request', [60, 260], 'build-request.js', {
    parameters: {
      mode: 'runOnceForAllItems',
      jsCode: read('build-request.js').replace('__PERSONA__', JSON.stringify(persona)),
    },
  }),
);

nodes.push({
  parameters: {
    method: 'POST',
    url: '={{ $json.endpoint }}',
    authentication: 'genericCredentialType',
    genericAuthType: 'httpHeaderAuth',
    sendBody: true,
    specifyBody: 'json',
    jsonBody: '={{ JSON.stringify($json.payload) }}',
    options: { timeout: 120000 },
  },
  id: idFor('Curate (LLM)'),
  name: 'Curate (LLM)',
  type: 'n8n-nodes-base.httpRequest',
  typeVersion: 4.2,
  position: [320, 260],
  retryOnFail: true,
  maxTries: 2,
  waitBetweenTries: 5000,
});

nodes.push(code('Parse + Quality Filter', [580, 260], 'parse.js'));

connections['Normalise + Dedupe'] = { main: [[{ node: 'Build Curation Request', type: 'main', index: 0 }]] };
connections['Build Curation Request'] = { main: [[{ node: 'Curate (LLM)', type: 'main', index: 0 }]] };
connections['Curate (LLM)'] = { main: [[{ node: 'Parse + Quality Filter', type: 'main', index: 0 }]] };

// ── gates ───────────────────────────────────────────────────
const ifNode = (name, position, leftValue, operator) => ({
  parameters: {
    conditions: {
      options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
      conditions: [{ id: idFor(`${name}:cond`), leftValue, rightValue: '', operator }],
      combinator: 'and',
    },
    options: {},
  },
  id: idFor(name),
  name,
  type: 'n8n-nodes-base.if',
  typeVersion: 2.2,
  position,
});

nodes.push(
  ifNode('Passed Quality Gate?', [860, 260], '={{ $json.publish }}', {
    type: 'boolean',
    operation: 'true',
    singleValue: true,
  }),
  ifNode('Dry Run?', [1120, 260], "={{ $('Config').first().json.dryRun }}", {
    type: 'boolean',
    operation: 'true',
    singleValue: true,
  }),
);

connections['Parse + Quality Filter'] = {
  main: [[{ node: 'Passed Quality Gate?', type: 'main', index: 0 }]],
};
connections['Passed Quality Gate?'] = {
  main: [
    [{ node: 'Dry Run?', type: 'main', index: 0 }],
    [{ node: 'Log Skip', type: 'main', index: 0 }],
  ],
};
connections['Dry Run?'] = {
  main: [
    [{ node: 'Draft Only', type: 'main', index: 0 }],
    [{ node: 'Publish to X', type: 'main', index: 0 }],
  ],
};

// ── publish + remember ──────────────────────────────────────
nodes.push({
  parameters: {
    method: 'POST',
    url: 'https://api.x.com/2/tweets',
    authentication: 'predefinedCredentialType',
    nodeCredentialType: 'twitterOAuth1Api',
    sendBody: true,
    specifyBody: 'json',
    jsonBody: '={{ JSON.stringify({ text: $json.text }) }}',
    options: { timeout: 30000 },
  },
  id: idFor('Publish to X'),
  name: 'Publish to X',
  type: 'n8n-nodes-base.httpRequest',
  typeVersion: 4.2,
  position: [1400, 120],
  retryOnFail: true,
  maxTries: 2,
  waitBetweenTries: 5000,
  notes:
    'X API v2 POST /2/tweets. Requires an X (Twitter) OAuth1 API credential with Read and Write permission.',
  notesInFlow: true,
});

nodes.push(code('Record + Remember', [1660, 120], 'record.js'));
nodes.push(code('Draft Only', [1400, 260], 'draft.js'));
nodes.push(code('Log Skip', [1400, 480], 'log-skip.js'));

nodes.push({
  parameters: {},
  id: idFor('Notify (optional)'),
  name: 'Notify (optional)',
  type: 'n8n-nodes-base.noOp',
  typeVersion: 1,
  position: [1940, 200],
  disabled: true,
  notes:
    'Swap for Slack / Telegram / Discord / email if you want a daily summary of what was published or drafted.',
  notesInFlow: true,
});

connections['Publish to X'] = { main: [[{ node: 'Record + Remember', type: 'main', index: 0 }]] };
connections['Record + Remember'] = { main: [[{ node: 'Notify (optional)', type: 'main', index: 0 }]] };
connections['Draft Only'] = { main: [[{ node: 'Notify (optional)', type: 'main', index: 0 }]] };

const workflow = {
  name: 'X Tweet AI Agent — daily tech curator',
  nodes,
  connections,
  settings: { executionOrder: 'v1', timezone: 'UTC' },
  pinData: {},
  active: false,
  versionId: idFor('version'),
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(workflow, null, 2) + '\n', 'utf8');
console.log(`built ${path.relative(process.cwd(), OUT) || OUT} — ${nodes.length} nodes`);
