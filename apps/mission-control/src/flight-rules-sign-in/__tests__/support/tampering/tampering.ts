import { isDeepStrictEqual } from 'node:util';

import { Refusal } from '#src/flight-rules-sign-in/__tests__/support/refusal/refusal.ts';

const alphabet =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Characters a value never holds, which a lenient decoder might skip or read as another. */
const strangers = ['=', '+', '/', '.', ' '];

/** The ways a value can be changed by one character. */
export class Tampering {
  /**
   * Values that differ from `value` by one character, at every position: removed, replaced by its
   * neighbour in the alphabet or by another character, or with a character inserted before it.
   */
  static oneCharacterChanges(value: string): string[] {
    const changed = new Set<string>();
    for (let at = 0; at < value.length; at += 1) {
      const before = value.slice(0, at);
      const after = value.slice(at + 1);
      const neighbour = alphabet[alphabet.indexOf(value.charAt(at)) ^ 1] ?? 'A';
      changed.add(before + after);
      for (const character of [neighbour, 'A', 'z', ...strangers]) {
        changed.add(before + character + after);
      }
      for (const character of ['A', ...strangers]) {
        changed.add(before + character + value.slice(at));
      }
    }
    for (const character of ['A', ...strangers]) {
      changed.add(value + character);
    }
    changed.delete(value);
    return [...changed];
  }

  /** Every value that differs from `value` in one part's last character, yet decodes to the same bytes. */
  static unusedBitChanges(value: string): string[] {
    const parts = value.split('.');
    return parts.flatMap((part, index) =>
      [...alphabet]
        .map((character) => part.slice(0, -1) + character)
        .filter(
          (twin) =>
            twin !== part &&
            Buffer.from(twin, 'base64url').equals(
              Buffer.from(part, 'base64url'),
            ),
        )
        .map((twin) => parts.with(index, twin).join('.')),
    );
  }

  /** The changed values that `open` does not refuse with an unexplained refusal. */
  static accepted(changed: string[], open: (value: string) => void): string[] {
    const unexplained = Refusal.unexplained();
    return changed.filter(
      (value) =>
        !isDeepStrictEqual(
          Refusal.of(() => open(value)),
          unexplained,
        ),
    );
  }
}
