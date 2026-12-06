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

describe('SvgMarkupScan of xml-stylesheet instructions', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';

  it.each([
    '<?xml-stylesheet data-href="x" href="https://evil.example/a.css"?>',
    '<?xml-stylesheet title="a href=\'b\'" href="https://evil.example/a.css"?>',
  ])('finds the real href behind an earlier pseudo-attribute: %s', (head) => {
    const found = SvgMarkupScan.scan(`${head}${svg}`);

    expect(found.unreadable).toBeNull();
    expect(found.externalReferences).toEqual(['https://evil.example/a.css']);
  });

  it('decodes character references in the href', () => {
    const found = SvgMarkupScan.scan(
      `<?xml-stylesheet href="https&#58;//example.com/b.css"?>${svg}`,
    );

    expect(found.externalReferences).toEqual(['https://example.com/b.css']);
  });

  it('reports an instruction whose pseudo-attributes do not parse as unreadable', () => {
    const found = SvgMarkupScan.scan(`<?xml-stylesheet href=a?>${svg}`);

    expect(found.unreadable).toContain('xml-stylesheet');
  });

  it('reports an instruction that closes the element early as unreadable', () => {
    const found = SvgMarkupScan.scan(`<?xml-stylesheet a="1"/><q ?>${svg}`);

    expect(found.unreadable).toContain('xml-stylesheet');
  });
});

describe('SvgMarkupScan of malformed documents near the upload limit', () => {
  const size = 2 * 1024 * 1024;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';

  it('stops at the first error of a malformed xml-stylesheet instruction, quickly', () => {
    const started = performance.now();

    const found = SvgMarkupScan.scan(
      `<?xml-stylesheet ${'a '.repeat(size / 2)}?>${svg}`,
    );

    expect(found.unreadable).toContain('xml-stylesheet');
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('stops at the first error of a document of stray closing tags, quickly', () => {
    const started = performance.now();

    const found = SvgMarkupScan.scan(`${svg}${'</x>'.repeat(size / 4)}`);

    expect(found.unreadable).toContain('not well-formed XML');
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
