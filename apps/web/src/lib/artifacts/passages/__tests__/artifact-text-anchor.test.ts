import { afterAll, describe, expect, it } from 'vitest';
import { NonceArtifactMessages } from '#lib/artifacts/artifact-messages.ts';
import type { ArtifactTextAnchor } from '#lib/artifacts/passages/artifact-text-anchor.ts';

const nonce = 'frame-nonce-1234';
const frame = new MessageChannel().port1;

const textAnchor = {
  quote: 'grouped layout',
  prefix: 'moves to the ',
  suffix: ' next week.',
  sourceLines: { start: 3, end: 5 },
};

const box = { x: 12, y: 80, width: 140, height: 18 };

const messages = new NonceArtifactMessages();

interface FrameData {
  source: string;
  nonce: string;
  type: string;
  textAnchor?: Partial<ArtifactTextAnchor>;
  box?: { x: number; y: number; width: number; height: number };
  attached?: number[];
  detached?: number[];
}

class Frames {
  static read(data: FrameData) {
    return messages.read({
      event: new MessageEvent('message', { source: frame, data }),
      frame,
      nonce,
    });
  }

  static selected(anchor: Partial<ArtifactTextAnchor>) {
    return {
      source: 'dash-artifact',
      nonce,
      type: 'text-selected',
      textAnchor: anchor,
      box,
    };
  }
}

const { read, selected } = Frames;

afterAll(() => {
  frame.close();
});

describe('what a document’s frame says about text', () => {
  it('takes the passage a person selected, with its box', () => {
    expect(read(selected(textAnchor))).toEqual({
      type: 'text-selected',
      textAnchor,
      box,
    });
  });

  it('takes that the selection is gone', () => {
    expect(
      read({ source: 'dash-artifact', nonce, type: 'text-selection-cleared' }),
    ).toEqual({ type: 'text-selection-cleared' });
  });

  it('takes which passages it attached and which it could not', () => {
    expect(
      read({
        source: 'dash-artifact',
        nonce,
        type: 'text-pins-resolved',
        attached: [1],
        detached: [2],
      }),
    ).toEqual({ type: 'text-pins-resolved', attached: [1], detached: [2] });
  });
});

describe('what a frame could use to overrun Dash through a passage', () => {
  it.each([
    ['an oversized quote', { ...textAnchor, quote: 'a'.repeat(2001) }],
    ['an empty quote', { ...textAnchor, quote: '' }],
    ['an oversized prefix', { ...textAnchor, prefix: 'a'.repeat(201) }],
    ['an oversized suffix', { ...textAnchor, suffix: 'a'.repeat(201) }],
    [
      'lines that end before they start',
      { ...textAnchor, sourceLines: { start: 5, end: 3 } },
    ],
    [
      'a line before the first',
      { ...textAnchor, sourceLines: { start: 0, end: 3 } },
    ],
    [
      'a fractional line',
      { ...textAnchor, sourceLines: { start: 1.5, end: 3 } },
    ],
  ])('ignores a passage with %s', (_name, anchor) => {
    expect(read(selected(anchor))).toBeNull();
  });

  it('ignores a passage whose box is not finite', () => {
    expect(
      read({
        ...selected(textAnchor),
        box: { ...box, width: Infinity },
      }),
    ).toBeNull();
  });
});

describe('what Dash tells a document’s frame', () => {
  it('has it mark passages, each with its number and text anchor', () => {
    expect(messages.textPins([{ number: 2, textAnchor }])).toEqual({
      type: 'text-pins',
      pins: [{ number: 2, textAnchor }],
    });
  });

  it('refuses to send more passages than the frame marks', () => {
    const pins = Array.from({ length: 101 }, (_, index) => ({
      number: index,
      textAnchor,
    }));

    expect(() => messages.textPins(pins)).toThrow();
  });

  it('has it drop its text selection', () => {
    expect(messages.clearSelection()).toEqual({ type: 'clear-selection' });
  });
});
