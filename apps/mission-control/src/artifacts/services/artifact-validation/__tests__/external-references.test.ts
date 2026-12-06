import { describe, expect, it } from 'vitest';

import { ExternalReferences } from '#src/artifacts/services/artifact-validation/external-references.ts';

describe('ExternalReferences.isExternal', () => {
  it.each([
    'http://example.com/a',
    'HTTPS://example.com/a',
    '//example.com/a',
    '\\\\example.com/a',
    '  \nhttps://example.com/a',
    'ht\ttps://example.com/a',
  ])('treats %j as outside the artifact', (url) => {
    expect(ExternalReferences.isExternal(url)).toBe(true);
  });

  it.each([
    'data:image/png;base64,AAAA',
    '#section',
    'logo.png',
    '/logo.png',
    'about:blank',
  ])('treats %j as inside the artifact', (url) => {
    expect(ExternalReferences.isExternal(url)).toBe(false);
  });
});

describe('ExternalReferences.inCss', () => {
  it('finds url() and @import targets, quoted or not', () => {
    const urls = ExternalReferences.inCss(
      'a{background:url(x.png)} b{background:url( "y.png" )} @import "z.css"; @import url(w.css);',
    );

    expect(urls).toEqual(['x.png', 'y.png', 'w.css', 'z.css']);
  });

  it('reads hex escapes and ignores what a comment hides', () => {
    const urls = ExternalReferences.inCss(
      '/* url(hidden.png) */ a{background:\\75rl(\\68ttps://x.example/a.png)}',
    );

    expect(urls).toEqual(['https://x.example/a.png']);
  });
});

describe('ExternalReferences.inSrcset', () => {
  it('finds each candidate, keeping the commas inside a data URL', () => {
    const urls = ExternalReferences.inSrcset(
      'a.png 1x, data:image/png;base64,AA,BB 2x, https://x.example/c.png 3x',
    );

    expect(urls).toEqual([
      'a.png',
      'data:image/png;base64,AA,BB',
      'https://x.example/c.png',
    ]);
  });
});
