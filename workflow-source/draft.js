// ─────────────────────────────────────────────────────────────
// Reached when a candidate passed every gate but the workflow is
// in dry-run mode. Nothing is published, nothing is remembered —
// you just get to read the post before it goes out.
// ─────────────────────────────────────────────────────────────
const p = $input.first().json || {};

return [
  {
    json: {
      status: 'draft-only',
      wouldPublish: true,
      text: p.text,
      chars: p.chars,
      trimNote: p.trimNote || null,
      type: p.type,
      topic: p.topic,
      source: p.pick ? p.pick.url : null,
      sourceTitle: p.pick ? p.pick.title : null,
      scores: p.scores,
      averageScore: p.averageScore,
      factRisk: p.factRisk,
      selfCritique: p.selfCritique,
      modelReason: p.reason,
      candidatesConsidered: p.candidatesConsidered,
    },
  },
];
