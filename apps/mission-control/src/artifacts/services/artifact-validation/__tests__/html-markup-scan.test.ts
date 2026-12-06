import { describe, expect, it } from 'vitest';

import { ValidationSamples } from '#src/artifacts/services/artifact-validation/__tests__/support/validation-samples.ts';
import { HtmlMarkupScan } from '#src/artifacts/services/artifact-validation/html-markup-scan.ts';

class Nesting {
  static of(depth: number, inner: string) {
    return `${'<div>'.repeat(depth)}${inner}${'</div>'.repeat(depth)}`;
  }
}

const external = '<img src="https://example.com/a.png">';

describe('HtmlMarkupScan of deeply nested documents', () => {
  it('stops reading HTML nested far past the limit, quickly', () => {
    const started = performance.now();

    const found = HtmlMarkupScan.scan(Nesting.of(100_000, external));

    expect(found.unreadable).toContain('nests elements more than 512 deep');
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('reads HTML at the limit and finds its external URL', () => {
    const found = HtmlMarkupScan.scan(Nesting.of(511, external));

    expect(found.unreadable).toBeNull();
    expect(found.externalReferences).toEqual(['https://example.com/a.png']);
  });

  it('rejects HTML one level past the limit', () => {
    expect(
      HtmlMarkupScan.scan(Nesting.of(512, external)).unreadable,
    ).not.toBeNull();
  });
});

describe('HtmlMarkupScan of inline frames', () => {
  const { frameChain } = ValidationSamples;

  it.each([1, 2, 8])('reads a frame %i deep and finds its URL', (depth) => {
    const found = HtmlMarkupScan.scan(frameChain(depth, external));

    expect(found.unreadable).toBeNull();
    expect(found.externalReferences).toEqual(['https://example.com/a.png']);
  });

  it('rejects frames nested past the limit', () => {
    expect(HtmlMarkupScan.scan(frameChain(9, external)).unreadable).toContain(
      'nests inline frames (srcdoc) more than 8 deep',
    );
  });

  it('stops reading a chain of frames that would cost more than its length allows, quickly', () => {
    const chain = frameChain(720, external);
    const started = performance.now();

    const found = HtmlMarkupScan.scan(chain);

    expect(chain.length).toBeGreaterThan(2_000_000);
    expect(found.unreadable).toContain('times its own length to read');
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
