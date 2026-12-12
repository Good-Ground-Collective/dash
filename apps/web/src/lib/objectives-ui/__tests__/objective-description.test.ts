import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import ObjectiveDescription from '#lib/objectives-ui/ObjectiveDescription.svelte';

describe('ObjectiveDescription', () => {
  const html = (source: string): string =>
    render(ObjectiveDescription, { props: { source } }).body;

  it('keeps raw HTML and script URLs as literal text', () => {
    const rendered = html(
      '<script>alert(1)</script>\n\n[go](javascript:alert(1))',
    );

    expect(rendered).toContain('&lt;script>alert(1)&lt;/script>');
    expect(rendered).not.toContain('<script>');
    expect(rendered).not.toContain('href="javascript:');
  });

  it('marks itself as the objective description', () => {
    expect(html('Why we build it')).toContain(
      'data-part="objective-description"',
    );
  });

  it('renders the body clamped from the first render', () => {
    expect(html('Why we build it')).toMatch(
      /class="[^"]*\bbody\b[^"]*\bclamped\b/u,
    );
  });
});
