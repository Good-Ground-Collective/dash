import { afterAll, describe, expect, it } from 'vitest';
import { NonceArtifactMessages } from '#lib/artifacts/artifact-messages.ts';
import type { ArtifactTextAnchor } from '#lib/artifacts/passages/artifact-text-anchor.ts';

const nonce = 'frame-nonce-1234';
const frame = new MessageChannel().port1;
const other = new MessageChannel().port1;

const anchor = {
  selector: '#title',
  textSnippet: 'Quarterly plan',
  box: { x: 10, y: 20, width: 100, height: 30 },
  viewportWidth: 420,
};

const textAnchor = {
  quote: 'grouped layout',
  prefix: 'moves to the ',
  suffix: ' next week.',
  sourceLines: { start: 3, end: 5 },
};

const textBox = { x: 12, y: 80, width: 140, height: 18 };
const selected = { source: 'dash-artifact', nonce, type: 'text-selected' };

const overruns: [string, Partial<ArtifactTextAnchor>][] = [
  ['an oversized quote', { quote: 'a'.repeat(2001) }],
  ['an empty quote', { quote: '' }],
  ['an oversized prefix', { prefix: 'a'.repeat(201) }],
  ['an oversized suffix', { suffix: 'a'.repeat(201) }],
  ['lines that end before they start', { sourceLines: { start: 5, end: 3 } }],
  ['a line before the first', { sourceLines: { start: 0, end: 3 } }],
  ['a fractional line', { sourceLines: { start: 1.5, end: 3 } }],
];

const messages = new NonceArtifactMessages();

afterAll(() => {
  frame.close();
  other.close();
});

describe('NonceArtifactMessages reading', () => {
  it.each([
    [
      'a ready signal',
      { source: 'dash-artifact', nonce, type: 'ready' },
      { type: 'ready' },
    ],
    [
      'a proposed choice',
      { source: 'dash-artifact', nonce, type: 'select', optionLabel: 'B' },
      { type: 'select', optionLabel: 'B' },
    ],
    [
      'a proposed note',
      { source: 'dash-artifact', nonce, type: 'comment', text: 'Hi' },
      { type: 'comment', text: 'Hi' },
    ],
    [
      'its height',
      { source: 'dash-artifact', nonce, type: 'height', height: 480 },
      { type: 'height', height: 480 },
    ],
    [
      'a picked element',
      { source: 'dash-artifact', nonce, type: 'picked', anchor },
      { type: 'picked', anchor },
    ],
    [
      'the pins it attached and could not',
      {
        source: 'dash-artifact',
        nonce,
        type: 'pins-resolved',
        attached: [1, 3],
        detached: [2],
      },
      { type: 'pins-resolved', attached: [1, 3], detached: [2] },
    ],
    [
      'a clicked pin',
      { source: 'dash-artifact', nonce, type: 'pin', number: 4 },
      { type: 'pin', number: 4 },
    ],
    [
      'an Escape key',
      { source: 'dash-artifact', nonce, type: 'key', key: 'Escape' },
      { type: 'key', key: 'Escape' },
    ],
  ])('takes %s from its own frame with its nonce', (_name, data, event) => {
    const read = messages.read({
      event: new MessageEvent('message', { source: frame, data }),
      frame,
      nonce,
    });

    expect(read).toEqual(event);
  });
});

describe('NonceArtifactMessages reading text', () => {
  it.each([
    [
      'the passage a person selected, with its box',
      { ...selected, textAnchor, box: textBox },
      { type: 'text-selected', textAnchor, box: textBox },
    ],
    [
      'that the text selection is gone',
      { source: 'dash-artifact', nonce, type: 'text-selection-cleared' },
      { type: 'text-selection-cleared' },
    ],
    [
      'the passages it attached and could not',
      {
        source: 'dash-artifact',
        nonce,
        type: 'text-pins-resolved',
        attached: [1],
        detached: [2],
      },
      { type: 'text-pins-resolved', attached: [1], detached: [2] },
    ],
  ])('takes %s from its own frame with its nonce', (_name, data, event) => {
    const read = messages.read({
      event: new MessageEvent('message', { source: frame, data }),
      frame,
      nonce,
    });

    expect(read).toEqual(event);
  });
});

describe('NonceArtifactMessages ignoring', () => {
  it('ignores a message with the wrong nonce', () => {
    const read = messages.read({
      event: new MessageEvent('message', {
        source: frame,
        data: {
          source: 'dash-artifact',
          nonce: 'another-nonce-9999',
          type: 'ready',
        },
      }),
      frame,
      nonce,
    });

    expect(read).toBeNull();
  });

  it('ignores a message from another window, even with the right nonce', () => {
    const read = messages.read({
      event: new MessageEvent('message', {
        source: other,
        data: { source: 'dash-artifact', nonce, type: 'ready' },
      }),
      frame,
      nonce,
    });

    expect(read).toBeNull();
  });

  it('ignores every message while there is no frame to come from', () => {
    const read = messages.read({
      event: new MessageEvent('message', {
        data: { source: 'dash-artifact', nonce, type: 'ready' },
      }),
      frame: null,
      nonce,
    });

    expect(read).toBeNull();
  });
});

describe('NonceArtifactMessages refusing what Dash does not know', () => {
  it.each([
    ['an unknown type', { source: 'dash-artifact', nonce, type: 'nav' }],
    ['another sender’s shape', { hello: 'world' }],
    [
      'an empty choice',
      { source: 'dash-artifact', nonce, type: 'select', optionLabel: '' },
    ],
    [
      'an oversized choice',
      {
        source: 'dash-artifact',
        nonce,
        type: 'select',
        optionLabel: 'x'.repeat(201),
      },
    ],
    [
      'a fractional height',
      { source: 'dash-artifact', nonce, type: 'height', height: 1.5 },
    ],
  ])('ignores %s', (_name, data) => {
    const read = messages.read({
      event: new MessageEvent('message', { source: frame, data }),
      frame,
      nonce,
    });

    expect(read).toBeNull();
  });
});

describe('NonceArtifactMessages refusing what a frame could use to overrun Dash', () => {
  it.each([
    [
      'an anchor with an oversized selector',
      {
        source: 'dash-artifact',
        nonce,
        type: 'picked',
        anchor: { ...anchor, selector: 'a'.repeat(1001) },
      },
    ],
    [
      'an anchor with an oversized snippet',
      {
        source: 'dash-artifact',
        nonce,
        type: 'picked',
        anchor: { ...anchor, textSnippet: 'a'.repeat(501) },
      },
    ],
    [
      'an anchor with a box that is not finite',
      {
        source: 'dash-artifact',
        nonce,
        type: 'picked',
        anchor: { ...anchor, box: { ...anchor.box, width: Infinity } },
      },
    ],
    [
      'more resolved pins than Dash ever sends',
      {
        source: 'dash-artifact',
        nonce,
        type: 'pins-resolved',
        attached: Array.from({ length: 101 }, (_, index) => index),
        detached: [],
      },
    ],
    ...overruns.map(([name, change]): [string, object] => [
      `a passage with ${name}`,
      { ...selected, textAnchor: { ...textAnchor, ...change }, box: textBox },
    ]),
    [
      'a passage with a box that is not finite',
      { ...selected, textAnchor, box: { ...textBox, width: Infinity } },
    ],
    [
      'a key other than Escape',
      { source: 'dash-artifact', nonce, type: 'key', key: 'Enter' },
    ],
  ])('ignores %s', (_name, data) => {
    const read = messages.read({
      event: new MessageEvent('message', { source: frame, data }),
      frame,
      nonce,
    });

    expect(read).toBeNull();
  });
});

describe('NonceArtifactMessages theme', () => {
  it('tells the frame the theme and mode to show', () => {
    expect(messages.theme({ theme: 'characters', mode: 'dark' })).toEqual({
      type: 'theme',
      theme: 'characters',
      mode: 'dark',
    });
  });
});

describe('NonceArtifactMessages picker and pins', () => {
  it('tells the frame to turn its picker on or off', () => {
    expect(messages.picker(true)).toEqual({ type: 'picker', on: true });
    expect(messages.picker(false)).toEqual({ type: 'picker', on: false });
  });

  it('tells the frame which comments to pin', () => {
    expect(messages.pins([{ number: 2, anchor }])).toEqual({
      type: 'pins',
      pins: [{ number: 2, anchor }],
    });
  });

  it('tells the frame to scroll to a pin', () => {
    expect(messages.focus(3)).toEqual({ type: 'focus', number: 3 });
    expect(() => messages.focus(-1)).toThrow();
  });

  it('tells the frame which passages to mark, each with its number and text anchor', () => {
    expect(messages.textPins([{ number: 2, textAnchor }])).toEqual({
      type: 'text-pins',
      pins: [{ number: 2, textAnchor }],
    });
  });

  it('tells the frame to drop its text selection', () => {
    expect(messages.clearSelection()).toEqual({ type: 'clear-selection' });
  });

  it('refuses to send more passages than the frame marks', () => {
    const pins = Array.from({ length: 101 }, (_, number) => ({
      number,
      textAnchor,
    }));

    expect(() => messages.textPins(pins)).toThrow();
  });

  it('refuses to send more pins than the frame draws', () => {
    const pins = Array.from({ length: 101 }, (_, index) => ({
      number: index,
      anchor,
    }));

    expect(() => messages.pins(pins)).toThrow();
  });
});
