import { afterAll, describe, expect, it } from 'vitest';
import { NonceArtifactMessages } from '#lib/artifacts/artifact-messages.ts';

const nonce = 'frame-nonce-1234';
const frame = new MessageChannel().port1;
const other = new MessageChannel().port1;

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

describe('NonceArtifactMessages theme', () => {
  it('tells the frame the theme and mode to show', () => {
    expect(messages.theme({ theme: 'characters', mode: 'dark' })).toEqual({
      type: 'theme',
      theme: 'characters',
      mode: 'dark',
    });
  });
});
