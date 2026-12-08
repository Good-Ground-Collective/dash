import { describe, expect, it } from 'vitest';

import { markdownSections } from '#src/bodies/markdown/markdown-sections.js';

describe('markdownSections', () => {
  it('reads the text under a section heading', () => {
    expect(markdownSections.subsectionText('## Why\n\nA reason.\n')).toBe(
      'A reason.',
    );
  });
});
