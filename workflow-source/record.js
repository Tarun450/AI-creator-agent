// ─────────────────────────────────────────────────────────────
// Runs only after a successful publish.
// Writes the post into workflow memory so tomorrow's run
// does not repeat the same tool, angle or hook.
// ─────────────────────────────────────────────────────────────
const cfg = $('Config').first().json;
const store = $getWorkflowStaticData('global');
const post = $('Parse + Quality Filter').first().json;
const out = $input.first().json || {};

const tweetId =
  out.id || out.id_str || (out.data && (out.data.id || out.data[0] && out.data[0].id)) || null;

store.posted = Array.isArray(store.posted) ? store.posted : [];
store.posted.push({
  at: new Date().toISOString(),
  tweetId,
  url: post.pick.url,
  title: post.pick.title || post.topic,
  type: post.type,
  topic: post.topic,
  text: post.text,
  score: post.averageScore,
});
if (store.posted.length > cfg.memorySize) {
  store.posted = store.posted.slice(-cfg.memorySize);
}
store.lastType = post.type;

return [
  {
    json: {
      status: 'published',
      tweetId,
      tweetUrl: tweetId ? `https://x.com/i/web/status/${tweetId}` : null,
      type: post.type,
      topic: post.topic,
      source: post.pick.url,
      averageScore: post.averageScore,
      scores: post.scores,
      chars: post.chars,
      text: post.text,
      memorySize: store.posted.length,
      postedAt: new Date().toISOString(),
    },
  },
];
