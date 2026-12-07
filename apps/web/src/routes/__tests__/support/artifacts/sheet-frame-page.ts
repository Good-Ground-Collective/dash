/** The mockup variants of the question-artifacts stub, shown live in the sheet. */
export class SheetFramePage {
  static readonly VARIANTS = {
    A: 'Dense table',
    B: 'Grouped by bench',
  } as const;

  /** Whether `variantKey` is one of the mockup variants. */
  static handles(variantKey: string): variantKey is 'A' | 'B' {
    return variantKey === 'A' || variantKey === 'B';
  }

  /** A mockup that proposes a pick and a note, relays Escape to its parent whether or not a picker is on, as the origin's bridge does, and follows `theme` messages from its parent. */
  static of(props: {
    variantKey: 'A' | 'B';
    theme: string;
    mode: string;
    nonce: string;
  }): string {
    const label = SheetFramePage.VARIANTS[props.variantKey];
    return `<!doctype html>
<html data-theme="${props.theme}" data-mode="${props.mode}">
<head><meta charset="utf-8"><title>${label}</title></head>
<body>
<h1>Layout ${props.variantKey}: ${label}</h1>
<button id="pick">Propose ${label}</button>
<button id="note">Propose a note</button>
<div style="height: 1200px"></div>
<script>
const nonce = ${JSON.stringify(props.nonce)};
const send = (message) => parent.postMessage({ source: 'dash-artifact', nonce, ...message }, '*');
document.getElementById('pick').onclick = () => send({ type: 'select', optionLabel: ${JSON.stringify(label)} });
document.getElementById('note').onclick = () => send({ type: 'comment', text: 'Tighten the rows' });
addEventListener('keydown', (event) => {
  if (event.key === 'Escape') send({ type: 'key', key: 'Escape' });
});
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
