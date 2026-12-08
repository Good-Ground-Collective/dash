import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FileFrameTextAnchors } from '#src/serving/services/frame-text-anchors/file-frame-text-anchors.ts';
import { TextAnchorsSession } from '#src/serving/services/frame-text-anchors/__tests__/support/text-anchors-session.ts';

let session: TextAnchorsSession;

beforeEach(() => {
  session = new TextAnchorsSession();
});

afterEach(() => {
  session.close();
});

describe('the script', () => {
  it('carries the frame’s nonce and never ends its own script element', () => {
    const script = new FileFrameTextAnchors().script({
      nonce: '</script><b>',
    });

    expect(script).not.toContain('</script');
    expect(script).toContain('dashArtifactTextAnchors(');
  });
});

describe('reporting the passage a person selects', () => {
  it('reports the quote with the text around it and the source lines of its block', async () => {
    await session.selectWithin({ selector: 'main > p', from: 4, to: 22 });

    expect(session.selectionMessages()).toEqual([
      {
        source: 'dash-artifact',
        nonce: TextAnchorsSession.NONCE,
        type: 'text-selected',
        textAnchor: {
          quote: 'benches page moves',
          prefix: 'Rollout notes The ',
          suffix: expect.stringMatching(/^ to the grouped layout next week\./u),
          sourceLines: { start: 3, end: 3 },
        },
        box: { x: 0, y: 0, width: 0, height: 0 },
      },
    ]);
  });

  it('reads through inline markup as the text a person sees', async () => {
    await session.select({
      from: { selector: 'main > p', offset: 4 },
      to: { selector: 'strong', offset: 7 },
    });

    expect(session.lastAnchor().quote).toBe(
      'benches page moves to the grouped',
    );
  });

  it('spans every block between the first and last selected line', async () => {
    await session.select({
      from: { selector: 'ul li:nth-child(1)', offset: 0 },
      to: { selector: 'main > p:nth-of-type(2)', offset: 7 },
    });

    expect(session.lastAnchor()).toMatchObject({
      quote:
        'Benches are grouped by machine. The status column moves left. Nothing',
      sourceLines: { start: 7, end: 10 },
    });
  });

  it('gives a heading its own line', async () => {
    await session.selectWithin({ selector: 'h1', from: 0, to: 7 });

    expect(session.lastAnchor()).toMatchObject({
      quote: 'Rollout',
      prefix: '',
      sourceLines: { start: 1, end: 1 },
    });
  });

  it('reports nothing for a selection that has no source line to map to', async () => {
    session.framed.setBody('<main><p>No lines here</p></main>');
    await session.selectWithin({
      selector: 'p',
      from: 0,
      to: 7,
      reports: false,
    });

    expect(session.selectionMessages()).toEqual([]);
  });
});

describe('a selection that ends or repeats', () => {
  it('says the selection is gone once it is', async () => {
    await session.selectWithin({ selector: 'h1', from: 0, to: 7 });

    await session.collapseSelection();

    expect(session.selectionMessages().map(({ type }) => type)).toEqual([
      'text-selected',
      'text-selection-cleared',
    ]);
  });

  it('reports a selection that does not change once', async () => {
    await session.selectWithin({ selector: 'h1', from: 0, to: 7 });
    await session.selectWithin({
      selector: 'h1',
      from: 0,
      to: 7,
      reports: false,
    });

    expect(session.selectionMessages()).toHaveLength(1);
  });

  it('cuts a quote at 2000 characters and ends the passage there', async () => {
    session.show(`${'word '.repeat(600)}\n`);

    await session.selectWithin({ selector: 'main > p', from: 0, to: 2990 });

    const { quote, suffix } = session.lastAnchor();
    expect(quote.length).toBeLessThanOrEqual(2000);
    expect(quote.endsWith('word')).toBe(true);
    expect(suffix.startsWith(' word')).toBe(true);
  });

  it('forgets a selection the parent clears, so the same passage can be selected again', async () => {
    await session.selectWithin({ selector: 'h1', from: 0, to: 7 });

    session.framed.receive({
      data: { type: 'clear-selection' },
      fromParent: true,
    });
    await session.framed.settled();
    await session.selectWithin({ selector: 'h1', from: 0, to: 7 });

    expect(session.selectionMessages().map(({ type }) => type)).toEqual([
      'text-selected',
      'text-selected',
    ]);
  });
});

describe('context cut at 200 UTF-16 code units', () => {
  it('never opens the prefix on half of an emoji at the 200 UTF-16 code unit cut', async () => {
    session.show(`😀${'a'.repeat(198)} target\n`);

    await session.selectWithin({ selector: 'main > p', from: 201, to: 207 });

    const { quote, prefix } = session.lastAnchor();
    expect(quote).toBe('target');
    expect(prefix).toBe(`${'a'.repeat(198)} `);
    expect(prefix.isWellFormed()).toBe(true);
  });

  it('never closes the suffix on half of an emoji at the 200 UTF-16 code unit cut', async () => {
    session.show(`target ${'a'.repeat(198)}😀\n`);

    await session.selectWithin({ selector: 'main > p', from: 0, to: 6 });

    const { quote, suffix } = session.lastAnchor();
    expect(quote).toBe('target');
    expect(suffix).toBe(` ${'a'.repeat(198)}`);
    expect(suffix.isWellFormed()).toBe(true);
  });

  it('keeps a whole emoji that opens the prefix exactly at the 200 UTF-16 code unit cut', async () => {
    session.show(`😀${'a'.repeat(197)} target\n`);

    await session.selectWithin({ selector: 'main > p', from: 200, to: 206 });

    const { quote, prefix } = session.lastAnchor();
    expect(quote).toBe('target');
    expect(prefix).toBe(`😀${'a'.repeat(197)} `);
  });

  it('keeps a whole emoji that closes the suffix exactly at the 200 UTF-16 code unit cut', async () => {
    session.show(`target ${'a'.repeat(197)}😀\n`);

    await session.selectWithin({ selector: 'main > p', from: 0, to: 6 });

    const { quote, suffix } = session.lastAnchor();
    expect(quote).toBe('target');
    expect(suffix).toBe(` ${'a'.repeat(197)}😀`);
  });
});
