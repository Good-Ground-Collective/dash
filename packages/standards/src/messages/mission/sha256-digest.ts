const roundConstants = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const initialState = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
  0x1f83d9ab, 0x5be0cd19,
];

const blockBytes = 64;

/**
 * The hash of a text, written out because the main entry point is bundled for the
 * browser and cannot use Node's crypto. It is the hash the Go twin of a scope key name uses.
 */
export class Sha256Digest {
  /** The hash of the text's UTF-8 bytes, as 64 lowercase hex characters. */
  static hex(text: string): string {
    const padded = Sha256Digest.pad(new TextEncoder().encode(text));
    const state = Uint32Array.from(initialState);
    const words = new Uint32Array(64);

    for (let start = 0; start < padded.length; start += blockBytes) {
      Sha256Digest.mixBlock(state, words, padded, start);
    }

    return Array.from(state, (word) => word.toString(16).padStart(8, '0')).join(
      '',
    );
  }

  private static pad(bytes: Uint8Array): Uint8Array {
    const paddedLength =
      Math.ceil((bytes.length + 9) / blockBytes) * blockBytes;
    const padded = new Uint8Array(paddedLength);
    const view = new DataView(padded.buffer);

    padded.set(bytes);
    padded[bytes.length] = 0x80;
    view.setUint32(paddedLength - 8, Math.floor((bytes.length * 8) / 2 ** 32));
    view.setUint32(paddedLength - 4, (bytes.length * 8) >>> 0);

    return padded;
  }

  private static mixBlock(
    state: Uint32Array,
    words: Uint32Array,
    padded: Uint8Array,
    start: number,
  ): void {
    const view = new DataView(padded.buffer, start, blockBytes);

    for (let index = 0; index < 16; index += 1) {
      words[index] = view.getUint32(index * 4);
    }
    for (let index = 16; index < 64; index += 1) {
      const early = Sha256Digest.at(words, index - 15);
      const late = Sha256Digest.at(words, index - 2);
      const slow =
        Sha256Digest.rotate(early, 7) ^
        Sha256Digest.rotate(early, 18) ^
        (early >>> 3);
      const fast =
        Sha256Digest.rotate(late, 17) ^
        Sha256Digest.rotate(late, 19) ^
        (late >>> 10);

      words[index] =
        Sha256Digest.at(words, index - 16) +
        slow +
        Sha256Digest.at(words, index - 7) +
        fast;
    }

    const work = Uint32Array.from(state);

    for (let index = 0; index < 64; index += 1) {
      Sha256Digest.mixRound(
        work,
        Sha256Digest.at(roundConstants, index) + Sha256Digest.at(words, index),
      );
    }

    for (let index = 0; index < 8; index += 1) {
      state[index] =
        Sha256Digest.at(state, index) + Sha256Digest.at(work, index);
    }
  }

  private static mixRound(work: Uint32Array, addend: number): void {
    const a = Sha256Digest.at(work, 0);
    const b = Sha256Digest.at(work, 1);
    const c = Sha256Digest.at(work, 2);
    const d = Sha256Digest.at(work, 3);
    const e = Sha256Digest.at(work, 4);
    const f = Sha256Digest.at(work, 5);
    const g = Sha256Digest.at(work, 6);
    const h = Sha256Digest.at(work, 7);
    const sumE =
      Sha256Digest.rotate(e, 6) ^
      Sha256Digest.rotate(e, 11) ^
      Sha256Digest.rotate(e, 25);
    const choice = (e & f) ^ (~e & g);
    const first = h + sumE + choice + addend;
    const sumA =
      Sha256Digest.rotate(a, 2) ^
      Sha256Digest.rotate(a, 13) ^
      Sha256Digest.rotate(a, 22);
    const majority = (a & b) ^ (a & c) ^ (b & c);

    work.set([first + sumA + majority, a, b, c, d + first, e, f, g]);
  }

  private static at(array: Uint32Array, index: number): number {
    return array[index] ?? 0;
  }

  private static rotate(word: number, bits: number): number {
    return (word >>> bits) | (word << (32 - bits));
  }
}
