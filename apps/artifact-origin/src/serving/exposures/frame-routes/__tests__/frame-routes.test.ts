import type { FastifyInstance } from 'fastify';
import { gunzipSync } from 'node:zlib';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  ServingFixtures,
  ServingHarness,
} from '#src/serving/__tests__/support/serving-harness.ts';

let app: FastifyInstance;

beforeEach(async () => {
  app = await ServingHarness.app();
});

afterEach(async () => {
  await app.close();
});

describe('GET /v/:versionId/:variantKey for an HTML variant', () => {
  it('puts the kit and then the bridge first in the head, ahead of the artifact’s own head', async () => {
    const response = await app.inject({ url: ServingFixtures.frameUrl('a') });

    const html = response.body;
    const kit = html.indexOf(`<style>${ServingFixtures.KIT_CSS}</style>`);
    const bridge = html.indexOf('<script>');
    const ownTitle = html.indexOf('<title>Login</title>');
    const ownStyle = html.indexOf('<style>body{color:red}</style>');
    expect(response.statusCode).toBe(200);
    expect(html.indexOf('<head>')).toBeLessThan(kit);
    expect(kit).toBeLessThan(bridge);
    expect(bridge).toBeLessThan(ownTitle);
    expect(bridge).toBeLessThan(ownStyle);
    expect(html).toContain('<h1>Sign in</h1>');
    expect(response.headers['content-type']).toBe('text/html; charset=utf-8');
  });

  it('injects the picker after the bridge and before the artifact’s own head', async () => {
    const response = await app.inject({ url: ServingFixtures.frameUrl('a') });

    const html = response.body;
    const bridge = html.indexOf('dashArtifactBridge(');
    const picker = html.indexOf('dashArtifactPicker(');
    expect(bridge).toBeGreaterThan(-1);
    expect(picker).toBeGreaterThan(bridge);
    expect(picker).toBeLessThan(html.indexOf('<title>Login</title>'));
  });

  it('sets the theme, mode and width on the html element and gives the bridge the nonce', async () => {
    const response = await app.inject({
      url: ServingFixtures.frameUrl(
        'a',
        `?theme=characters&mode=dark&width=420&nonce=${ServingFixtures.NONCE}`,
      ),
    });

    expect(response.body).toContain(
      '<html lang="en" data-theme="characters" data-mode="dark" data-width="420">',
    );
    expect(response.body).toContain(`"nonce":"${ServingFixtures.NONCE}"`);
  });

  it('falls back to the disciplined theme in light mode when the query is missing or malformed', async () => {
    const response = await app.inject({
      url: ServingFixtures.frameUrl(
        'a',
        '?theme=neon&mode=blue&width=wide&nonce=<script>',
      ),
    });

    expect(response.body).toContain(
      '<html lang="en" data-theme="disciplined" data-mode="light">',
    );
    expect(response.body).toContain('"nonce":""');
  });
});

describe('GET /v/:versionId/:variantKey for an image variant', () => {
  it('wraps the image in a minimal page that shows it at its natural size', async () => {
    const response = await app.inject({
      url: ServingFixtures.frameUrl('shot', '?theme=characters&mode=light'),
    });

    const encoded = Buffer.from(ServingFixtures.PNG).toString('base64');
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain(
      `<img alt="" src="data:image/png;base64,${encoded}">`,
    );
    expect(response.body).toContain('max-width:none');
    expect(response.body).toContain('data-theme="characters"');
    expect(response.body).toContain(
      `<style>${ServingFixtures.KIT_CSS}</style>`,
    );
    expect(response.body.indexOf('dashArtifactPicker(')).toBeGreaterThan(
      response.body.indexOf('dashArtifactBridge('),
    );
  });
});

describe('GET /v/:versionId/:variantKey for a Markdown variant', () => {
  it('writes a document around the converted text, in the kit, with the bridge and the runtime', async () => {
    const response = await app.inject({
      url: ServingFixtures.frameUrl(
        'notes',
        `?theme=characters&mode=dark&width=420&nonce=${ServingFixtures.NONCE}`,
      ),
    });

    const html = response.body;
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(html).toContain(
      '<html lang="en" data-theme="characters" data-mode="dark" data-width="420">',
    );
    expect(html).toContain('<meta name="viewport"');
    expect(html).toContain(`<style>${ServingFixtures.KIT_CSS}</style>`);
    expect(html).toContain(`"nonce":"${ServingFixtures.NONCE}"`);
    expect(html).toContain(
      '<main class="dash-prose"><h1 id="notes">Notes</h1>',
    );
    expect(html).toContain('<table>');
    expect(html.indexOf('dashArtifactBridge')).toBeLessThan(
      html.indexOf('dashArtifactDocument();'),
    );
  });

  it('keeps raw HTML in the text as text', async () => {
    const response = await app.inject({
      url: ServingFixtures.frameUrl('notes'),
    });

    expect(response.body).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(response.body).not.toContain('<script>alert(1)');
  });

  it('brings Mermaid only when the document has a diagram to draw', async () => {
    const plain = await app.inject({ url: ServingFixtures.frameUrl('notes') });
    const withDiagram = await app.inject({
      url: ServingFixtures.frameUrl('flow'),
    });

    expect(plain.body).not.toContain(ServingFixtures.MERMAID_SOURCE);
    expect(withDiagram.body).toContain(
      `<script>${ServingFixtures.MERMAID_SOURCE}</script>`,
    );
    expect(withDiagram.body).toContain('<pre class="mermaid">graph TD');
  });
});

describe('GET /v/:versionId/:variantKey for a document variant', () => {
  it('writes a reading page whose blocks carry their source lines', async () => {
    const response = await app.inject({
      url: `/v/${ServingFixtures.DOCUMENT_VERSION_ID}/doc`,
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain(
      '<main class="dash-prose dash-reading"><h1 id="plan" data-source-lines="1-1">Plan</h1>',
    );
    expect(response.body).toContain('<p data-source-lines="3-3">First');
    expect(response.body).toContain('<table data-source-lines="5-7">');
  });

  it('installs the text anchor script after the page it works on, under the frame’s nonce', async () => {
    const response = await app.inject({
      url: `/v/${ServingFixtures.DOCUMENT_VERSION_ID}/doc?nonce=nonce-12345678`,
    });

    const html = response.body;
    expect(html).toContain(
      'dashArtifactTextAnchors({"nonce":"nonce-12345678"})',
    );
    expect(html.indexOf('dashArtifactDocument();')).toBeLessThan(
      html.indexOf('dashArtifactTextAnchors('),
    );
  });

  it('leaves a Markdown variant of a markdown artifact without source lines or text anchors', async () => {
    const response = await app.inject({
      url: ServingFixtures.frameUrl('notes'),
    });

    expect(response.body).not.toContain('data-source-lines');
    expect(response.body).not.toContain('dash-reading');
    expect(response.body).not.toContain('dashArtifactTextAnchors');
  });
});

describe('GET /v/:versionId/:variantKey for a Mermaid variant', () => {
  it('puts the escaped diagram source in a page with Mermaid inlined ahead of the runtime', async () => {
    const response = await app.inject({
      url: ServingFixtures.frameUrl('diagram', '?theme=disciplined&mode=dark'),
    });

    const html = response.body;
    expect(response.statusCode).toBe(200);
    expect(html).toContain('data-theme="disciplined" data-mode="dark"');
    expect(html).toContain(
      '<pre class="mermaid">graph TD\n  A["&lt;b&gt;Start&lt;/b&gt;"] --&gt; B\n</pre>',
    );
    expect(html).not.toContain('<b>Start</b>');
    expect(html.indexOf(ServingFixtures.MERMAID_SOURCE)).toBeLessThan(
      html.indexOf('dashArtifactDocument();'),
    );
  });

  it('loads nothing from outside the page', async () => {
    const response = await app.inject({
      url: ServingFixtures.frameUrl('diagram'),
    });

    expect(response.body).not.toMatch(/<script[^>]*\ssrc=|<link\b/iu);
  });

  it('is compressed for a client that accepts gzip, with the sandboxing headers kept', async () => {
    const plain = await app.inject({
      url: ServingFixtures.frameUrl('diagram'),
    });
    const response = await app.inject({
      url: ServingFixtures.frameUrl('diagram'),
      headers: { 'accept-encoding': 'gzip' },
    });

    expect(response.headers['content-encoding']).toBe('gzip');
    expect(response.headers['content-security-policy']).toBe(
      plain.headers['content-security-policy'],
    );
    expect(response.headers['content-security-policy']).toBeDefined();
    expect(response.headers['cache-control']).toBe('no-store');
    expect(gunzipSync(response.rawPayload).toString('utf8')).toBe(plain.body);
  });

  it('is sent as it is to a client that accepts no encoding', async () => {
    const response = await app.inject({
      url: ServingFixtures.frameUrl('diagram'),
    });

    expect(response.headers['content-encoding']).toBeUndefined();
  });
});

describe('GET /v/:versionId/:variantKey for what cannot be served', () => {
  it.each([
    ['a version id that is not a UUID', '/v/not-a-uuid/a'],
    ['a version nobody has', '/v/30000000-0000-4000-8000-0000000000ff/a'],
    ['a variant the version lacks', ServingFixtures.frameUrl('missing')],
    ['a variant whose object is gone', ServingFixtures.frameUrl('gone')],
  ])('answers 404 for %s', async (_name, url) => {
    const response = await app.inject({ url });

    expect(response.statusCode).toBe(404);
  });
});
