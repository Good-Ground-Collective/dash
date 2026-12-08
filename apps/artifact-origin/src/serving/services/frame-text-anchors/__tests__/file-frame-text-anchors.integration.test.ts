import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TextAnchorsSession } from '#src/serving/services/frame-text-anchors/__tests__/support/text-anchors-session.ts';

let session: TextAnchorsSession;

beforeEach(() => {
  session = new TextAnchorsSession();
});

afterEach(() => {
  session.close();
});

describe('passages that stay attached', () => {
  it('attaches a passage that is still there, with a numbered pin', async () => {
    const textAnchor = await session.selectedAnchor({
      selector: 'strong',
      from: 0,
      to: 14,
    });

    expect(await session.resolved([{ number: 4, textAnchor }])).toEqual({
      attached: [4],
      detached: [],
    });
    expect(session.pinNumbers()).toEqual(['4']);
  });

  it('attaches a passage that moved, by its quote', async () => {
    const textAnchor = await session.selectedAnchor({
      selector: 'strong',
      from: 0,
      to: 14,
    });
    session.replaceContent(
      '# Notes\n\nA new opening.\n\nWe chose the **grouped layout** after all.\n',
    );

    expect(await session.resolved([{ number: 1, textAnchor }])).toEqual({
      attached: [1],
      detached: [],
    });
  });
});

describe('passages that are not attached', () => {
  it('does not attach a passage that was edited, and never guesses a near match', async () => {
    const textAnchor = await session.selectedAnchor({
      selector: 'strong',
      from: 0,
      to: 14,
    });
    session.replaceContent(
      'The benches page moves to the **grouped design** next week.\n',
    );

    expect(await session.resolved([{ number: 1, textAnchor }])).toEqual({
      attached: [],
      detached: [1],
    });
    expect(session.pinNumbers()).toEqual([]);
  });

  it('keeps attached and detached apart when asked about several at once', async () => {
    const kept = await session.selectedAnchor({
      selector: 'strong',
      from: 0,
      to: 14,
    });
    const lost = await session.selectedAnchor({
      selector: 'h1',
      from: 0,
      to: 7,
    });
    session.replaceContent('# Release notes\n\nThe **grouped layout**.\n');

    expect(
      await session.resolved([
        { number: 1, textAnchor: kept },
        { number: 2, textAnchor: lost },
      ]),
    ).toEqual({ attached: [1], detached: [2] });
  });

  it('ignores pins whose shape is not a text anchor', async () => {
    const result = await session.resolved([
      { number: 1, textAnchor: { quote: '' } },
      { number: 2, textAnchor: null },
    ]);

    expect(result).toEqual({ attached: [], detached: [] });
  });
});

describe('a page whose content changes under its pins', () => {
  it('re-resolves the pins when the content changes', async () => {
    const textAnchor = await session.selectedAnchor({
      selector: 'strong',
      from: 0,
      to: 14,
    });
    await session.resolved([{ number: 1, textAnchor }]);

    session.replaceContent('Nothing left of it.\n');
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(
      session.framed.posted
        .filter(({ type }) => type === 'text-pins-resolved')
        .map(({ attached, detached }) => ({ attached, detached })),
    ).toEqual([
      { attached: [1], detached: [] },
      { attached: [], detached: [1] },
    ]);
    expect(session.pinNumbers()).toEqual([]);
  });
});

describe('a quote that appears more than once', () => {
  const twice = [
    'Alpha intro text before. Ship it now. Alpha text after it.',
    '',
    'Other words come before. Ship it now. Other words go after.',
    '',
  ].join('\n');
  const swapped = [
    'Other words come before. Ship it now. Other words go after.',
    '',
    'Alpha intro text before. Ship it now. Alpha text after it.',
    '',
  ].join('\n');

  async function secondOccurrence() {
    session.show(twice);
    return session.selectedAnchor({
      selector: 'main > p:nth-of-type(2)',
      from: 'Other words come before. '.length,
      to: 'Other words come before. Ship it now.'.length,
    });
  }

  it('picks the occurrence its prefix and suffix single out, even when the paragraphs swap places', async () => {
    const textAnchor = await secondOccurrence();
    session.replaceContent(swapped);
    session.recordMarkedParagraphs();

    const result = await session.resolved([{ number: 1, textAnchor }]);

    expect(result).toEqual({ attached: [1], detached: [] });
    expect(session.markedParagraphs()).toEqual([
      'Other words come before. Ship it now. Other words go after.',
    ]);
  });

  it('does not attach when the surroundings no longer tell the occurrences apart', async () => {
    const textAnchor = await secondOccurrence();
    session.replaceContent(
      [
        'Zzz qqq. Ship it now. Zzz qqq.',
        '',
        'Yyy ppp. Ship it now. Yyy ppp.',
        '',
      ].join('\n'),
    );

    expect(await session.resolved([{ number: 1, textAnchor }])).toEqual({
      attached: [],
      detached: [1],
    });
  });
});

describe('a marked passage and its parent', () => {
  it('tells the parent a pin was clicked and scrolls to a passage it is asked to', async () => {
    const textAnchor = await session.selectedAnchor({
      selector: 'strong',
      from: 0,
      to: 14,
    });
    await session.resolved([{ number: 3, textAnchor }]);
    session.framed.run(
      'window.scrolledTo = null; Element.prototype.scrollIntoView = function () { window.scrolledTo = this.localName; }',
    );

    session.clickPin(3);
    session.framed.receive({
      data: { type: 'focus', number: 3 },
      fromParent: true,
    });
    await session.framed.settled();

    expect(
      session.framed.posted.filter(({ type }) => type === 'pin'),
    ).toMatchObject([{ number: 3 }]);
    expect(session.framed.run('window.scrolledTo')).toBe('strong');
  });

  it('answers only its parent', async () => {
    const textAnchor = await session.selectedAnchor({
      selector: 'strong',
      from: 0,
      to: 14,
    });

    session.framed.receive({
      data: { type: 'text-pins', pins: [{ number: 1, textAnchor }] },
      fromParent: false,
    });
    await session.framed.settled();

    expect(
      session.framed.posted.filter(({ type }) => type === 'text-pins-resolved'),
    ).toEqual([]);
  });
});
