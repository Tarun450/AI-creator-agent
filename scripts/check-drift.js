#!/usr/bin/env node
/**
 * Fails when workflows/x-tweet-ai-agent.json is out of date with
 * workflow-source/. Keeps the generated artifact honest.
 *
 *   node scripts/check-drift.js
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const committed = path.join(root, 'workflows', 'x-tweet-ai-agent.json');
const build = path.join(root, 'workflow-source', 'build.js');
const temp = path.join(os.tmpdir(), `x-tweet-ai-agent-${process.pid}.json`);

try {
  execFileSync(process.execPath, [build, temp], { stdio: 'pipe' });
  const a = fs.readFileSync(committed, 'utf8');
  const b = fs.readFileSync(temp, 'utf8');

  if (a === b) {
    console.log('workflow artifact is up to date');
    process.exit(0);
  }

  const al = a.split('\n');
  const bl = b.split('\n');
  const first = al.findIndex((line, i) => line !== bl[i]);
  console.error('workflows/x-tweet-ai-agent.json does not match workflow-source/.');
  console.error(`first difference at line ${first + 1}:`);
  console.error(`  committed: ${(al[first] || '').trim().slice(0, 120)}`);
  console.error(`  built    : ${(bl[first] || '').trim().slice(0, 120)}`);
  console.error('\nRun: npm run build');
  process.exit(1);
} finally {
  fs.existsSync(temp) && fs.unlinkSync(temp);
}
