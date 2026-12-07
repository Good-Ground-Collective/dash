import { readFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { z } from 'zod';

import { OriginDocumentStub } from '#support/artifacts/origin-document-stub.ts';
import { SheetFramePage } from '#support/artifacts/sheet-frame-page.ts';

const bridgeSource = readFileSync(
  new URL(
    '../../../../../../artifact-origin/src/serving/resources/frame-bridge/frame-bridge.js',
    import.meta.url,
  ),
  'utf8',
);

const pickerSource = readFileSync(
  new URL(
    '../../../../../../artifact-origin/src/serving/resources/frame-bridge/picker.js',
    import.meta.url,
  ),
  'utf8',
);

const frameQuerySchema = z.object({
  theme: z.enum(['characters', 'disciplined']).catch('characters'),
  mode: z.enum(['light', 'dark']).catch('light'),
  nonce: z
    .string()
    .regex(/^[\w-]{8,64}$/u)
    .catch(''),
  width: z.coerce.number().int().min(1).max(4000).nullable().catch(null),
});

/**
 * Stands in for the artifact origin, which the web e2e tests reach on the Mission Control stub's port: a different origin from the web app, as in production. `GET /v/:versionId/:variantKey` answers a page under the origin's own CSP, `sandbox allow-scripts` and `connect-src 'none'` included. The page reports what a script in a sandboxed frame can do (`#probe`), runs the origin's real picker script, proposes a choice from a button, forges a message under the wrong nonce from another, and follows `theme` messages from its parent as the origin's bridge does. The variants `notes` (Markdown) and `diagram` (Mermaid) are written by the origin's own frame wrapper.
 */
export class ArtifactFrameStub {
  private readonly originDocuments = new OriginDocumentStub();

  serve(props: { response: ServerResponse; url: URL }): void {
    const query = frameQuerySchema.parse(
      Object.fromEntries(props.url.searchParams),
    );
    const [, , versionId = '', variantKey = ''] = props.url.pathname.split('/');
    const page = this.page({ variantKey, versionId, query });

    props.response.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': [
        'sandbox allow-scripts',
        "default-src 'none'",
        "script-src 'unsafe-inline'",
        "style-src 'unsafe-inline'",
        'img-src data: blob:',
        'font-src data:',
        "connect-src 'none'",
        "form-action 'none'",
        "base-uri 'none'",
        'frame-ancestors http://localhost:*',
      ].join('; '),
    });
    props.response.end(page);
  }

  private page(props: {
    variantKey: string;
    versionId: string;
    query: z.output<typeof frameQuerySchema>;
  }): string {
    if (OriginDocumentStub.handles(props.variantKey)) {
      return this.originDocuments.page({
        variantKey: props.variantKey,
        frame: props.query,
      });
    }
    if (SheetFramePage.handles(props.variantKey)) {
      return SheetFramePage.of({
        variantKey: props.variantKey,
        versionId: props.versionId,
        ...props.query,
      });
    }
    return props.variantKey === 'viewport-tall'
      ? ArtifactFrameStub.viewportTallPage(props.query)
      : ArtifactFrameStub.page(props.query);
  }

  /** Whether `pathname` asks for an artifact frame. */
  static handles(pathname: string): boolean {
    return /^\/v\/[^/]+\/[^/]+$/u.test(pathname);
  }

  /** A page whose body is as tall as the viewport, with the default margins, running the origin's real bridge: the case where reporting the page's height could feed back into the frame's own viewport. */
  private static viewportTallPage(
    query: z.output<typeof frameQuerySchema>,
  ): string {
    return `<!doctype html>
<html data-theme="${query.theme}" data-mode="${query.mode}">
<head><meta charset="utf-8"><title>Viewport-tall artifact</title></head>
<body style="min-height: 100vh">
<h1>Viewport-tall artifact</h1>
<script>
(function () {
${bridgeSource}
dashArtifactBridge(${JSON.stringify({ nonce: query.nonce })});
})();
</script>
</body>
</html>`;
  }

  private static page(query: z.output<typeof frameQuerySchema>): string {
    return `<!doctype html>
<html data-theme="${query.theme}" data-mode="${query.mode}">
<head><meta charset="utf-8"><title>Stub artifact</title></head>
<body>
<h1>Stub artifact</h1>
<button id="choose">Choose B</button>
<button id="forge">Forge</button>
<div style="height: 240px"></div>
<pre id="probe"></pre>
<script>
(function () {
${pickerSource}
dashArtifactPicker(${JSON.stringify({ nonce: query.nonce })});
})();
</script>
<script>
const nonce = ${JSON.stringify(query.nonce)};
const send = (message) => parent.postMessage({ source: 'dash-artifact', nonce, ...message }, '*');
const probe = {};
try {
  probe.cookie = document.cookie === '' ? 'empty' : 'readable';
} catch (error) {
  probe.cookie = error.name;
}
fetch('/api/auth/get-session', { credentials: 'include' })
  .then(() => { probe.fetch = 'allowed'; }, () => { probe.fetch = 'blocked'; })
  .finally(() => { document.getElementById('probe').textContent = JSON.stringify(probe); });
document.getElementById('choose').onclick = () => send({ type: 'select', optionLabel: 'Option B' });
document.getElementById('forge').onclick = () => parent.postMessage({ source: 'dash-artifact', nonce: 'wrong-nonce-0000', type: 'select', optionLabel: 'Forged' }, '*');
addEventListener('message', (event) => {
  if (event.source === parent && event.data.type === 'theme') {
    document.documentElement.dataset.theme = event.data.theme;
    document.documentElement.dataset.mode = event.data.mode;
  }
});
send({ type: 'ready' });
send({ type: 'height', height: 300 });
</script>
</body>
</html>`;
  }
}
