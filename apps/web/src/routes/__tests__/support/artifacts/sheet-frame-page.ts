import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const pickerSource = readFileSync(
  createRequire(import.meta.url).resolve(
    '@dash/artifact-origin/frame-bridge/picker.js',
  ),
  'utf8',
);

/** The mockup variants of the question-artifacts stub, shown live in the sheet. */
export class SheetFramePage {
  /** The id of the first version of the Studio artifact, whose page has an element the later ones lack and a total under another id. */
  static readonly FIRST_VERSION_SUFFIX = '401';

  static readonly VARIANTS = {
    A: 'Dense table',
    B: 'Grouped by bench',
  } as const;

  /** Whether `variantKey` is one of the mockup variants. */
  static handles(variantKey: string): variantKey is 'A' | 'B' {
    return variantKey === 'A' || variantKey === 'B';
  }

  /** A mockup that proposes a pick and a note, runs the origin's real picker, relays Escape to its parent whether or not a picker is on, as the origin's picker does, and follows `theme` messages from its parent. Its table, its markup-looking text and its total are the elements the comment tests pick. The first version has a note the later ones lack, and its total under an id the later ones changed. */
  static of(props: {
    variantKey: 'A' | 'B';
    versionId: string;
    theme: string;
    mode: string;
    nonce: string;
  }): string {
    const label = SheetFramePage.VARIANTS[props.variantKey];
    const first = props.versionId.endsWith(SheetFramePage.FIRST_VERSION_SUFFIX);
    const legacy = first ? '<p id="legacy-note">Legacy export note</p>' : '';
    const total = first
      ? '<p id="total-v1">Total: 12 benches</p>'
      : '<p id="total-now">Total: 12 benches</p>';
    return `<!doctype html>
<html data-theme="${props.theme}" data-mode="${props.mode}">
<head><meta charset="utf-8"><title>${label}</title></head>
<body>
<h1>Layout ${props.variantKey}: ${label}</h1>
<button id="pick">Propose ${label}</button>
<button id="note">Propose a note</button>
<table>
  <thead><tr><th>Bench</th><th>Agent</th><th>State</th><th>Load</th><th>Tool</th></tr></thead>
  <tbody><tr><td>studio-mini</td><td>juniper</td><td>busy</td><td>72%</td><td>pnpm test</td></tr></tbody>
</table>
<p id="markup">&lt;img src=x onerror=alert(1)&gt; Total</p>
${legacy}
${total}
<div style="height: 1200px"></div>
<p id="footer-note">Footer note</p>
<script>
(function () {
${pickerSource}
dashArtifactPicker(${JSON.stringify({ nonce: props.nonce })});
})();
</script>
<script>
const nonce = ${JSON.stringify(props.nonce)};
const send = (message) => parent.postMessage({ source: 'dash-artifact', nonce, ...message }, '*');
document.getElementById('pick').onclick = () => send({ type: 'select', optionLabel: ${JSON.stringify(label)} });
document.getElementById('note').onclick = () => send({ type: 'comment', text: 'Tighten the rows' });
addEventListener('message', (event) => {
  if (event.source === parent && event.data.type === 'theme') {
    document.documentElement.dataset.theme = event.data.theme;
    document.documentElement.dataset.mode = event.data.mode;
  }
});
send({ type: 'ready' });
</script>
</body>
</html>`;
  }
}
