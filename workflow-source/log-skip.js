// ─────────────────────────────────────────────────────────────
// Reached when nothing cleared the bar. This is the healthy,
// expected outcome on quiet news days: the account says nothing
// rather than padding the timeline.
// ─────────────────────────────────────────────────────────────
const r = $input.first().json || {};

return [
  {
    json: {
      status: 'skipped',
      issues: r.issues || [],
      modelReason: r.reason || null,
      scores: r.scores || {},
      averageScore: r.averageScore || 0,
      topic: r.topic || null,
      candidatesConsidered: r.candidatesConsidered || 0,
    },
  },
];
