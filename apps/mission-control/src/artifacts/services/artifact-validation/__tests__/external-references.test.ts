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

describe('ExternalReferences.isEmbeddedDocument', () => {
  it.each([
    '\u0001data:text/html,x',
    '\u0000 data:image/svg+xml,x',
    'da\nta:text/html,x',
  ])('treats %j as an embedded document', (url) => {
    expect(ExternalReferences.isEmbeddedDocument(url)).toBe(true);
  });

  it.each(['\u0001data:image/png;base64,AA', 'logo.png'])(
    'treats %j as no document',
    (url) => {
      expect(ExternalReferences.isEmbeddedDocument(url)).toBe(false);
    },
  );
});

describe('ExternalReferences.inCss', () => {
  it('finds url() and @import targets, quoted or not', () => {
    const urls = ExternalReferences.inCss(
      'a{background:url(x.png)} b{background:url( "y.png" )} @import "z.css"; @import url(w.css);',
    );

    expect(urls).toEqual(['x.png', 'y.png', 'z.css', 'w.css']);
  });

  it('finds the strings of image-set() and -webkit-image-set(), nested url() or not', () => {
    const urls = ExternalReferences.inCss(
      'a{background:image-set("a.png" 1x, \'https://x.example/b.png\' 2x)} b{background:-webkit-image-set(url(c.png) 1x, "//y.example/d.png" 2x)}',
    );

    expect(urls).toEqual(
      expect.arrayContaining([
        'a.png',
        'https://x.example/b.png',
        '//y.example/d.png',
      ]),
    );
    expect(urls.filter((url) => ExternalReferences.isExternal(url))).toEqual([
      'https://x.example/b.png',
      '//y.example/d.png',
    ]);
  });

  it('reads hex escapes and ignores what a comment hides', () => {
    const urls = ExternalReferences.inCss(
      '/* url(hidden.png) */ a{background:\\75rl(\\68ttps://x.example/a.png)}',
    );

    expect(urls).toEqual(['https://x.example/a.png']);
  });
});

describe('ExternalReferences.inCss with deeply nested functions', () => {
  const depth = 200_000;

  it('reads strings under thousands of enclosing functions in linear time', () => {
    const started = performance.now();

    const urls = ExternalReferences.inCss(
      `${'f('.repeat(depth)}${'"x" '.repeat(depth)}${')'.repeat(depth)}`,
    );

    expect(urls).toEqual([]);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('still finds a string inside an image-set() among the nested functions', () => {
    const started = performance.now();

    const urls = ExternalReferences.inCss(
      `a{b:image-set(${'f('.repeat(depth)}"https://x.example/a.png" ${')'.repeat(depth)})}`,
    );

    expect(urls).toEqual(['https://x.example/a.png']);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('ExternalReferences.inCss as a CSS tokenizer reads it', () => {
  it('ignores strings that are not URLs and URLs that are not valid', () => {
    const urls = ExternalReferences.inCss(
      'a::after{content:"https://x.example/a.png"} b{background:url(bad url.png)} /* @import "https://x.example/c.css"; */',
    );

    expect(urls).toEqual([]);
  });

  it('finds an @import string after a comment and spacing', () => {
    const urls = ExternalReferences.inCss(
      '@import/**/\n"https://x.example/a.css" screen;',
    );

    expect(urls).toEqual(['https://x.example/a.css']);
  });

  it('decodes escapes inside an unquoted url() and a string', () => {
    const urls = ExternalReferences.inCss(
      'a{background:url(https\\3a //x.example/a.png)} @import "ht\\74ps://x.example/b.css";',
    );

    expect(urls).toEqual([
      'https://x.example/a.png',
      'https://x.example/b.css',
    ]);
  });
});

describe('ExternalReferences.inCss with data: stylesheets', () => {
  it('reads the URLs a data: stylesheet imports in turn', () => {
    const encoded = ExternalReferences.inCss(
      '@import "data:text/css,body%7Bbackground%3Aurl%28https%3A%2F%2Fexample.com%2Fa.png%29%7D";',
    );
    const base64 = ExternalReferences.inCss(
      `@import "data:text/css;base64,${Buffer.from('@import "https://example.com/b.css";').toString('base64')}";`,
    );

    expect(encoded).toContain('https://example.com/a.png');
    expect(base64).toContain('https://example.com/b.css');
  });

  it('drops escaped line breaks inside a string, as CSS parsing does', () => {
    const urls = ExternalReferences.inCss(
      'body{background:url("ht\\\ntps://example.com/a.png")}',
    );

    expect(urls).toEqual(['https://example.com/a.png']);
  });

  it('decodes the valid escapes of a data: stylesheet that also holds stray or invalid ones', () => {
    const stray = ExternalReferences.inDataStylesheet(
      'data:text/css,body%7Bbackground%3Aurl(https%3A%2F%2Fexample.com%2Fa.png)%7D/*%*/',
    );
    const invalid = ExternalReferences.inDataStylesheet(
      'data:text/css,body%7Bbackground%3Aurl(https%3A%2F%2Fexample.com%2Fb.png)%7D/*%FF*/',
    );

    expect(stray).toEqual(['https://example.com/a.png']);
    expect(invalid).toEqual(['https://example.com/b.png']);
  });

  it('reads each stylesheet in a deep chain of data: imports once', () => {
    let css = '@import "https://example.com/deepest.css";';
    for (let level = 0; level < 16; level += 1) {
      css = `@import "data:text/css;base64,${Buffer.from(css).toString('base64')}";`;
    }

    const urls = ExternalReferences.inCss(css);

    expect(urls).toHaveLength(17);
    expect(urls).toContain('https://example.com/deepest.css');
  });

  it('reads a data: stylesheet that two patterns find at every level once', () => {
    let css = '@import "https://example.com/deepest.css";';
    for (let level = 0; level < 16; level += 1) {
      const url = `data:text/css;base64,${Buffer.from(css).toString('base64')}`;
      css = `body{background:image-set(url("${url}") 1x)}`;
    }

    const urls = ExternalReferences.inCss(css);

    expect(urls.length).toBeLessThan(40);
    expect(urls).toContain('https://example.com/deepest.css');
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
