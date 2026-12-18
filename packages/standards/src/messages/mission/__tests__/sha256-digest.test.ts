import { describe, expect, it } from 'vitest';

import { Sha256Digest } from '#src/messages/mission/sha256-digest.js';

describe('Sha256Digest', () => {
  it.each([
    [
      'nothing',
      '',
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    ],
    [
      'abc',
      'abc',
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    ],
    [
      'text that fills a block and spills into a second',
      'a'.repeat(64),
      'ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb',
    ],
    [
      'non-ASCII text, by its UTF-8 bytes',
      'é🚀',
      '5db4d7b036b83313f6bf71b894e20df431c6641a66b76a9a34f09025568468d2',
    ],
  ])('hashes %s', (_description, text, expected) => {
    expect(Sha256Digest.hex(text)).toBe(expected);
  });
});
