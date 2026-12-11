import { describe, expect, it } from 'vitest';

import { technicalWriteupBlockEditor } from '#src/bodies/block-editors/technical-writeup-block-editor.js';

const variants = [
  ['LF', (text: string) => text],
  ['CRLF', (text: string) => text.replace(/\n/g, '\r\n')],
] as const;

describe.each(variants)('technicalWriteupBlockEditor in %s', (_name, eol) => {
  const heading = '## High-level technical writeup\n';
  const subsections = '### A\n\nfirst\n\n### B\n\nsecond\n';
  const both = [
    { heading: 'A', markdown: 'first' },
    { heading: 'B', markdown: 'second' },
  ];

  it('returns an unchanged writeup as it was', () => {
    const input = eol(
      `${heading}\n**Context:** epic #1\n\nProse.\n\n${subsections}`,
    );

    expect(
      technicalWriteupBlockEditor.edit(input, {
        context: 'epic #1',
        subsections: both,
      }),
    ).toBe(input);
  });

  it('removes an existing context line', () => {
    expect(
      technicalWriteupBlockEditor.edit(
        eol(`${heading}\n**Context:** epic #1\n\nProse.\n`),
        { context: undefined, subsections: [] },
      ),
    ).toBe(eol(`${heading}\n\nProse.\n`));
  });

  it('removes the context line when it is set to an empty string', () => {
    expect(
      technicalWriteupBlockEditor.edit(eol(`${heading}\n**Context:** x\n`), {
        context: '',
        subsections: [],
      }),
    ).toBe(eol(`${heading}\n`));
  });

  it('rewrites the text of an existing context line', () => {
    expect(
      technicalWriteupBlockEditor.edit(eol(`${heading}\n**Context:** old\n`), {
        context: 'new',
        subsections: [],
      }),
    ).toBe(eol(`${heading}\n**Context:** new\n`));
  });
});

describe.each(variants)(
  'technicalWriteupBlockEditor context insertion and subsections in %s',
  (_name, eol) => {
    const heading = '## High-level technical writeup\n';
    const subsections = '### A\n\nfirst\n\n### B\n\nsecond\n';

    it('inserts a context line after the blank line that follows the heading', () => {
      expect(
        technicalWriteupBlockEditor.edit(eol(`${heading}\nProse.\n`), {
          context: 'epic #2',
          subsections: [],
        }),
      ).toBe(eol(`${heading}\n**Context:** epic #2\n\nProse.\n`));
    });

    it('inserts a context line into a writeup with no blank line after the heading', () => {
      expect(
        technicalWriteupBlockEditor.edit(eol(`${heading}Prose.\n`), {
          context: 'epic #2',
          subsections: [],
        }),
      ).toBe(eol(`${heading}\n**Context:** epic #2\n\nProse.\n`));
    });

    it('drops a subsection that is no longer listed', () => {
      expect(
        technicalWriteupBlockEditor.edit(eol(`${heading}\n${subsections}`), {
          subsections: [{ heading: 'A', markdown: 'first' }],
        }),
      ).toBe(eol(`${heading}\n### A\n\nfirst\n\n`));
    });

    it('renames a subsection and keeps the one after it', () => {
      expect(
        technicalWriteupBlockEditor.edit(eol(`${heading}\n${subsections}`), {
          subsections: [
            { heading: 'Renamed', markdown: 'first' },
            { heading: 'B', markdown: 'second' },
          ],
        }),
      ).toBe(eol(`${heading}\n### Renamed\n\nfirst\n\n### B\n\nsecond\n`));
    });

    it('rewrites the text of one subsection only', () => {
      expect(
        technicalWriteupBlockEditor.edit(eol(`${heading}\n${subsections}`), {
          subsections: [
            { heading: 'A', markdown: 'first' },
            { heading: 'B', markdown: 'changed' },
          ],
        }),
      ).toBe(eol(`${heading}\n### A\n\nfirst\n\n### B\n\nchanged\n`));
    });
  },
);

describe.each(variants)(
  'technicalWriteupBlockEditor closing hash sequences in %s',
  (_name, eol) => {
    const heading = '## High-level technical writeup\n';
    const both = [
      { heading: 'A', markdown: 'first' },
      { heading: 'B', markdown: 'second' },
    ];

    it('treats a subsection heading with a closing hash sequence as its stripped name and keeps it as written', () => {
      const input = eol(
        `${heading}\n### A ###\n\nfirst\n\n### B ##\n\nsecond\n`,
      );

      expect(
        technicalWriteupBlockEditor.edit(input, { subsections: both }),
      ).toBe(input);
    });

    it('keeps the closing hash sequence when only the text of that subsection changes', () => {
      expect(
        technicalWriteupBlockEditor.edit(
          eol(`${heading}\n### A ###\n\nfirst\n`),
          { subsections: [{ heading: 'A', markdown: 'changed' }] },
        ),
      ).toBe(eol(`${heading}\n### A ###\n\nchanged\n`));
    });
  },
);
