import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { PostcssKitBuilder } from '#src/serving/services/kit-building/postcss-kit-builder.ts';

const themeDirectory = new URL(
  '../../../../../../web/src/lib/theme/themes/',
  import.meta.url,
);

const fixture = `
@import url('https://fonts.example.test/x.css');

[data-theme='alpha'] {
  color-scheme: light;
  --font-body: 'Alpha Sans Variable', ui-sans-serif, system-ui, sans-serif;
  --font-display: var(--font-body);
  --ink: #111;
}

[data-theme='alpha'][data-mode='dark'] {
  color-scheme: dark;
  --ink: #eee;
}

:root[data-theme='alpha'] :is(h1, h2) {
  font-weight: 800;
}

.pill {
  color: red;
}

@font-face {
  font-family: 'Alpha Sans Variable';
  src: url('alpha.woff2');
}
`;

describe('PostcssKitBuilder', () => {
  it('keeps each theme’s token blocks and leaves out everything that styles Dash’s pages', () => {
    const kit = new PostcssKitBuilder().build({
      themeFiles: [fixture],
      proseCss: '',
    });

    expect(kit).toContain("[data-theme='alpha'] {");
    expect(kit).toContain("[data-theme='alpha'][data-mode='dark'] {");
    expect(kit).toContain('--ink: #eee;');
    expect(kit).not.toContain(':root');
    expect(kit).not.toContain('.pill');
    expect(kit).not.toContain('@import');
    expect(kit).not.toContain('@font-face');
  });

  it('keeps only the system fallbacks of a font token, so nothing is loaded', () => {
    const kit = new PostcssKitBuilder().build({
      themeFiles: [fixture],
      proseCss: '',
    });

    expect(kit).toContain('--font-body: ui-sans-serif, system-ui, sans-serif;');
    expect(kit).toContain('--font-display: var(--font-body);');
    expect(kit).not.toContain('Alpha Sans');
  });

  it('carries both of the web app’s themes in light and dark with no external load', () => {
    const themeFiles = ['disciplined.css', 'characters.css'].map((name) =>
      readFileSync(new URL(name, themeDirectory), 'utf8'),
    );

    const kit = new PostcssKitBuilder().build({ themeFiles, proseCss: '' });

    for (const selector of [
      "[data-theme='disciplined'] {",
      "[data-theme='disciplined'][data-mode='dark'] {",
      "[data-theme='characters'] {",
      "[data-theme='characters'][data-mode='dark'] {",
    ]) {
      expect(kit).toContain(selector);
    }
    for (const token of ['--bg:', '--surface:', '--ink:', '--space-4:']) {
      expect(kit).toContain(token);
    }
    expect(kit).not.toMatch(/url\(|@import|@font-face|Variable|DM Mono/u);
    expect(kit).not.toMatch(/^\s*(?:h1|\.|:root)/mu);
  });
});

describe('PostcssKitBuilder prose styles', () => {
  it('puts the prose styles after the tokens, as written', () => {
    const prose = '.dash-prose h1 { font-size: var(--font-size-xl); }';

    const kit = new PostcssKitBuilder().build({
      themeFiles: [fixture],
      proseCss: prose,
    });

    expect(kit.indexOf(prose)).toBeGreaterThan(
      kit.indexOf("[data-mode='dark']"),
    );
  });

  it('has prose styles that use only tokens every theme defines', () => {
    const themeFiles = ['disciplined.css', 'characters.css'].map((name) =>
      readFileSync(new URL(name, themeDirectory), 'utf8'),
    );
    const proseCss = readFileSync(
      new URL('../../../resources/prose/prose.css', import.meta.url),
      'utf8',
    );
    const kit = new PostcssKitBuilder().build({ themeFiles, proseCss: '' });

    const used = [...proseCss.matchAll(/var\((--[\w-]+)\)/gu)].map(
      (match) => match[1],
    );

    expect(used.length).toBeGreaterThan(10);
    for (const token of new Set(used)) {
      expect(kit).toContain(`${token}:`);
    }
    expect(proseCss).not.toMatch(/#[\da-f]{3,8}\b|\brgb\(|\bhsl\(/iu);
  });
});
