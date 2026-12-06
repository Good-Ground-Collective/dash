import { describe, expect, it } from 'vitest';

import { SvgMarkupScan } from '#src/artifacts/services/artifact-validation/svg-markup-scan.ts';

class Nesting {
  static of(depth: number, inner: string) {
    return `<svg xmlns="http://www.w3.org/2000/svg">${'<g>'.repeat(depth)}${inner}${'</g>'.repeat(depth)}</svg>`;
  }
}

const external = '<image href="https://example.com/a.png"/>';

describe('SvgMarkupScan of deeply nested documents', () => {
  it('stops reading an SVG nested far past the limit, quickly', () => {
    const started = performance.now();

    const found = SvgMarkupScan.scan(Nesting.of(100_000, external));

    expect(found.unreadable).toContain('nests elements more than 256 deep');
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('reads an SVG at the limit and finds its external URL', () => {
    const found = SvgMarkupScan.scan(Nesting.of(254, external));

    expect(found.unreadable).toBeNull();
    expect(found.externalReferences).toEqual(['https://example.com/a.png']);
  });

  it('rejects an SVG one level past the limit', () => {
    expect(
      SvgMarkupScan.scan(Nesting.of(255, external)).unreadable,
    ).not.toBeNull();
  });
});

describe('SvgMarkupScan of inline frames', () => {
  it('reads the HTML document of an iframe inside foreignObject', () => {
    const found = SvgMarkupScan.scan(
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><iframe xmlns="http://www.w3.org/1999/xhtml" srcdoc="&lt;img src=https://example.com/a.png&gt;&lt;script&gt;1&lt;/script&gt;"/></foreignObject></svg>',
    );

    expect(found.unreadable).toBeNull();
    expect(found.scripts).toBe(true);
    expect(found.externalReferences).toEqual(['https://example.com/a.png']);
  });
});
