# Contributing

This repository holds one importable n8n workflow. Its generated artifact is
`workflows/x-tweet-ai-agent.json`, rebuilt from the readable sources in
`workflow-source/`.

## Before you open a PR

1. `npm install` — there are no dependencies, but this pins Node 18+.
2. Make your change inside `workflow-source/`.
3. Run `npm run build` — the artifact must regenerate.
4. Run `npm test` — all 31 checks must pass.
5. Run `npm run check` — fail if the artifact drifted from its sources.
6. Commit both the source change and the regenerated artifact.

## Do not

- Edit `workflows/x-tweet-ai-agent.json` by hand — it is overwritten by `build.js`.
- Add dependencies. The whole point is zero-runtime besides n8n.
- Change the published voice without updating `workflow-source/persona.md`.
- Lower the quality gate because "a post is better than nothing".

## Issues

Open one for broken feeds, false rejections, or a source you want added. Include the output of `Log Skip` — it explains the decision in plain English.

## License

MIT. Fork it, replace the persona, keep the gate.
