# Kit preview

`dash-artifact.css` and `dash-artifact-bridge.js` are a preview copy of what the Dash artifact origin injects into every HTML artifact. They are here so an agent can open its page locally with the same tokens and a working `window.dash`. Dash injects the real ones when it shows the artifact, so never reference these files from a page you publish.

Both files are generated from the artifact origin's build and must not be edited by hand. After the theme tokens, prose styles or bridge change, regenerate them:

```sh
pnpm --filter @dash/artifact-origin sync-kit-preview
```

A test in `apps/artifact-origin` and the `Check artifact kit preview` step in CI fail when they differ from what the build produces.
