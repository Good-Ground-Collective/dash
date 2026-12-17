/** An entry that repeats an earlier one: where it is, and where its value first appeared. */
export type Repeat = { index: number; first: number };

/** Finds repeated values in a list. */
export class RepeatedValues {
  /** Each repeated value once, at the first entry that repeats an earlier one. `[a, b, a, a]` gives index 2 only. */
  static in(values: readonly unknown[]): Repeat[] {
    const firstSeen = new Map<unknown, number>();
    const reported = new Set<unknown>();
    const repeats: Repeat[] = [];

    values.forEach((value, index) => {
      const first = firstSeen.get(value);
      if (first === undefined) {
        firstSeen.set(value, index);
      } else if (!reported.has(value)) {
        reported.add(value);
        repeats.push({ index, first });
      }
    });

    return repeats;
  }
}
