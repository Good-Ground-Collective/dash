const fnvOffsetBasis = 0x81_1c_9d_c5;
const fnvPrime = 0x01_00_01_93;

/** Turns an agent's name into the number that decides its shape, so the same agent looks the same in every session. */
export class NameSeed {
  static of(name: string): number {
    let hash = fnvOffsetBasis;
    for (const character of name.normalize('NFC')) {
      hash ^= character.codePointAt(0) ?? 0;
      hash = Math.imul(hash, fnvPrime) >>> 0;
    }
    return hash >>> 0;
  }
}
