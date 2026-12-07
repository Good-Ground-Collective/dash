import { describe, expect, it } from 'vitest';

import { DivergentSamples } from '#src/artifacts/services/artifact-validation/__tests__/support/divergent-samples.ts';
import { ValidationSamples } from '#src/artifacts/services/artifact-validation/__tests__/support/validation-samples.ts';

const { html, page, problems, svg } = ValidationSamples;

describe('html that loads nothing from outside', () => {
  it.each(ValidationSamples.passingHtml())('passes %s', (_name, content) => {
    expect(problems({ content })).toEqual([]);
  });

  it('reports a missing viewport meta', () => {
    expect(problems({ content: html('<title>x</title>') })).toMatchObject([
      { code: 'missing-viewport' },
    ]);
  });
});

describe('html that reaches outside the artifact', () => {
  it.each(ValidationSamples.externalHtml())('reports %s', (_name, content) => {
    expect(problems({ content })).toMatchObject([
      { code: 'external-resource' },
    ]);
  });

  it('reports an iframe of a data document behind a control character', () => {
    const found = problems({
      content: page(
        '<iframe src="&#1;data:text/html,%3Cimg%20src=https://example.com/a%3E"></iframe>',
      ),
    });

    expect(found).toMatchObject([{ code: 'external-resource' }]);
  });

  it('reports a base element', () => {
    const found = problems({ content: page('<base href="data:text/html,x">') });

    expect(found).toMatchObject([
      { code: 'external-resource', message: expect.stringContaining('<base>') },
    ]);
  });

  it('reports a refresh redirect', () => {
    const found = problems({
      content: page('<meta http-equiv="Refresh" content="0;url=#next">'),
    });

    expect(found).toMatchObject([
      {
        code: 'external-resource',
        message: expect.stringContaining('refresh'),
      },
    ]);
  });

  it.each([
    [
      'a srcdoc',
      '<iframe srcdoc="<meta http-equiv=&quot;refresh&quot; content=&quot;0;url=https://example.com&quot;>"></iframe>',
    ],
    [
      'a srcdoc inside a srcdoc',
      '<iframe srcdoc="&lt;iframe srcdoc=&quot;&amp;lt;meta http-equiv=&amp;quot;refresh&amp;quot; content=&amp;quot;0;url=https://example.com&amp;quot;&amp;gt;&quot;&gt;&lt;/iframe&gt;"></iframe>',
    ],
  ])('reports a refresh redirect in %s', (_name, frame) => {
    const found = problems({ content: page(frame) });

    expect(found).toMatchObject([
      {
        code: 'external-resource',
        message: expect.stringContaining('refresh'),
      },
    ]);
  });
});

describe('inline frames', () => {
  const asImage = { kind: 'image', mediaType: 'image/svg+xml' } as const;
  const foreignFrame = svg(
    '<foreignObject><iframe xmlns="http://www.w3.org/1999/xhtml" srcdoc="&lt;img src=https://example.com/a.png&gt;&lt;script&gt;1&lt;/script&gt;"/></foreignObject>',
  );

  it('reports what an iframe inside an svg foreignObject loads and runs', () => {
    expect(problems({ ...asImage, content: foreignFrame })).toEqual([
      expect.objectContaining({
        code: 'external-resource',
        message: expect.stringContaining('https://example.com/a.png'),
      }),
      expect.objectContaining({
        code: 'external-resource',
        message: expect.stringContaining('holds script'),
      }),
    ]);
  });

  it('reports what a frame two deep loads', () => {
    const content = page(
      '',
      ValidationSamples.frameChain(2, '<img src=https://example.com/a.png>'),
    );

    expect(problems({ content })).toMatchObject([
      {
        code: 'external-resource',
        message: expect.stringContaining('https://example.com/a.png'),
      },
    ]);
  });
});

describe('inline frames near the upload cap', () => {
  const asImage = { kind: 'image', mediaType: 'image/svg+xml' } as const;
  const chain = ValidationSamples.frameChain(
    719,
    '<img src=https://example.com/a.png>',
  );

  it.each([
    [
      'an html page',
      {},
      page(
        '',
        `<iframe srcdoc="${chain.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"></iframe>`,
      ),
    ],
    [
      'an svg',
      asImage,
      svg(
        `<foreignObject><iframe xmlns="http://www.w3.org/1999/xhtml" srcdoc="${chain.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')}"/></foreignObject>`,
      ),
    ],
  ] as const)(
    'rejects %s holding a chain of frames near the upload cap, quickly',
    (_name, media, content) => {
      const started = performance.now();

      const found = problems({ ...media, content });

      expect(content.length).toBeGreaterThan(2_000_000);
      expect(content.length).toBeLessThan(2 * 1024 * 1024);
      expect(found).toMatchObject([
        {
          code: 'unsupported-kind',
          message: expect.stringContaining('inline frames (srcdoc)'),
        },
      ]);
      expect(performance.now() - started).toBeLessThan(1000);
    },
  );
});

describe('what a problem says', () => {
  it('names the variant and the URLs', () => {
    const [problem] = problems({
      content: page(
        '',
        '<img src="https://one.example/a.png"><img src="https://two.example/b.png">',
      ),
    });

    expect(problem?.message).toContain('“a”');
    expect(problem?.message).toContain('https://one.example/a.png');
    expect(problem?.message).toContain('https://two.example/b.png');
  });

  it('reports each kind of problem in a page once', () => {
    const content = html(
      '<base href="#">',
      '<img src="https://x.example/a.png">',
    );

    expect(problems({ content }).map(({ code }) => code)).toEqual([
      'missing-viewport',
      'external-resource',
      'external-resource',
    ]);
  });
});

describe('svg images', () => {
  const asImage = { kind: 'image', mediaType: 'image/svg+xml' } as const;

  it.each(ValidationSamples.passingSvg())('passes %s', (_name, content) => {
    expect(problems({ ...asImage, content })).toEqual([]);
  });

  it.each(ValidationSamples.unsafeSvg())('reports %s', (_name, content) => {
    expect(problems({ ...asImage, content })).toMatchObject([
      { code: 'external-resource' },
    ]);
  });

  it('reads a data image in an svg as inert', () => {
    expect(
      problems({
        ...asImage,
        content: svg('<image href="data:image/png;base64,AAAA"/>'),
      }),
    ).toEqual([]);
  });
});

describe('svg images in another encoding', () => {
  const asImage = { kind: 'image', mediaType: 'image/svg+xml' } as const;

  it.each(ValidationSamples.utf16Svgs())(
    'reads %s by its byte order mark and finds the script',
    (_name, content) => {
      expect(problems({ ...asImage, content })).toMatchObject([
        { code: 'external-resource' },
      ]);
    },
  );

  it.each([
    ['a four-byte encoding, little endian', [0xff, 0xfe, 0, 0, 0x3c, 0, 0, 0]],
    ['a four-byte encoding, big endian', [0, 0, 0xfe, 0xff, 0, 0, 0, 0x3c]],
    ['a two-byte encoding without a mark', [0x3c, 0, 0x73, 0]],
  ])('reports %s as text that cannot be checked', (_name, bytes) => {
    expect(
      problems({ ...asImage, content: Uint8Array.from(bytes) }),
    ).toMatchObject([{ code: 'unsupported-kind' }]);
  });
});

describe('media types and kinds', () => {
  it.each([
    ['html', 'image/png'],
    ['image', 'text/html'],
    ['markdown', 'text/html'],
    ['document', 'text/html'],
    ['mermaid', 'text/markdown'],
  ] as const)(
    'reports a %s artifact whose variant is %s',
    (kind, mediaType) => {
      expect(problems({ kind, mediaType, content: 'x' })).toMatchObject([
        { code: 'unsupported-kind' },
      ]);
    },
  );

  it.each([
    ['image', 'image/png'],
    ['image', 'image/jpeg'],
    ['image', 'image/webp'],
    ['markdown', 'text/markdown'],
    ['document', 'text/markdown'],
    ['mermaid', 'text/vnd.mermaid'],
  ] as const)(
    'passes a %s artifact whose variant is %s without reading it',
    (kind, mediaType) => {
      expect(problems({ kind, mediaType, content: null })).toEqual([]);
    },
  );

  it.each([
    ['markdown', 'text/markdown'],
    ['document', 'text/markdown'],
    ['mermaid', 'text/vnd.mermaid'],
  ] as const)(
    'passes %s text that holds markup and links, because the origin shows it as text',
    (kind, mediaType) => {
      const content =
        '<script src="https://example.com/a.js"></script>\n[x](javascript:alert(1)) ![y](https://example.com/a.png)';

      expect(problems({ kind, mediaType, content })).toEqual([]);
    },
  );

  it('reports html whose stored content is gone', () => {
    expect(problems({ content: null })).toMatchObject([
      { code: 'hash-mismatch' },
    ]);
  });
});

describe('documents a browser reads differently from a tolerant scan', () => {
  it.each(DivergentSamples.rejected())(
    'rejects %s',
    (_name, mediaType, content, message) => {
      const kind = mediaType === 'text/html' ? 'html' : 'image';

      expect(problems({ kind, mediaType, content })).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'external-resource',
            message: expect.stringContaining(message),
          }),
        ]),
      );
    },
  );

  it.each(DivergentSamples.unreadableSvg())(
    'rejects %s as one a browser would not show',
    (_name, content) => {
      expect(
        problems({ kind: 'image', mediaType: 'image/svg+xml', content }),
      ).toMatchObject([{ code: 'unsupported-kind' }]);
    },
  );
});
