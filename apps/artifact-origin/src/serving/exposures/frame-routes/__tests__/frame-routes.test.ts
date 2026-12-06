import type { FastifyInstance } from 'fastify';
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

describe('GET /v/:versionId/:variantKey for what cannot be served', () => {
  it.each([
    ['a version id that is not a UUID', '/v/not-a-uuid/a'],
    ['a version nobody has', '/v/30000000-0000-4000-8000-0000000000ff/a'],
    ['a variant the version lacks', ServingFixtures.frameUrl('missing')],
    ['a variant whose object is gone', ServingFixtures.frameUrl('gone')],
    ['a variant that is not shown yet', ServingFixtures.frameUrl('notes')],
  ])('answers 404 for %s', async (_name, url) => {
    const response = await app.inject({ url });

    expect(response.statusCode).toBe(404);
  });
});
