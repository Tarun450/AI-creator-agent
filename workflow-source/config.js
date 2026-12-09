// ─────────────────────────────────────────────────────────────
// AI CREATOR AGENT · configuration
// This is the only node you normally need to edit.
// ─────────────────────────────────────────────────────────────
const config = {
  // ── identity ──
  handle: '@yourhandle',

  // ── model ──
  // Any OpenAI-compatible endpoint works: OpenRouter, OpenAI, Groq, Ollama (/v1), LM Studio.
  endpoint: 'https://openrouter.ai/api/v1/chat/completions',
  model: 'anthropic/claude-sonnet-4.5',
  temperature: 0.85,
  maxTokens: 1200,
  jsonMode: true, // set false for Ollama / models without response_format support

  // ── safety ──
  dryRun: true, // TRUE = prepares the post but never publishes. Start here.
  minAverageScore: 8.4, // LLM self-score average (1-10) required to publish
  minPerCriterion: 7, // every single criterion must reach this
  maxTweetChars: 275, // X allows 280, keep a little headroom

  // ── curation ──
  candidatesForLLM: 28, // how many raw candidates are sent to the model
  memorySize: 150, // how many past posts to remember for de-duplication

  // ── editorial ──
  language: 'English',
  allowedTypes: [
    'tool-discovery',
    'github-repo',
    'product-breakdown',
    'prompt',
    'workflow',
    'roadmap',
    'lesson',
    'analysis',
    'security-tip',
    'release',
  ],
  bannedPhrases: [
    'game-changer',
    'game changer',
    'unlock the power',
    'unlock your',
    'revolutionize',
    'revolutionise',
    'mind-blowing',
    'mind blowing',
    'in today\u2019s fast-paced',
    "in today's fast-paced",
    'dive into',
    'delve into',
    'secret nobody',
    'nobody talks about',
    'let that sink in',
    'follow for more',
    'like if you agree',
    '10x your',
    'supercharge',
    'must-have',
    'you won\u2019t believe',
    "you won't believe",
    'change the game',
    'the future is here',
  ],
};

return [{ json: config }];
