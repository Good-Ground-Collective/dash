import type { Priority } from '@dash/integrations-core';

import type { PriorityChoice } from '#src/objectives/contracts/field-mapping.ts';

const labelPattern = /^\s*P(?<rank>[123])\b/iu;
const prefixPattern = /^\s*P\s*(?<rank>[123])(?!\d)/iu;

const ranked: ReadonlyMap<string, Priority> = new Map([
  ['1', 'P1'],
  ['2', 'P2'],
  ['3', 'P3'],
]);

const named: ReadonlyMap<string, Priority> = new Map([
  ['urgent', 'P1'],
  ['highest', 'P1'],
  ['critical', 'P1'],
  ['high', 'P1'],
  ['medium', 'P2'],
  ['low', 'P3'],
  ['lowest', 'P3'],
]);

/** The priority Dash gives a tracker's value when its owner has chosen none. */
export class PriorityDefaults {
  /**
   * A value starting with P1, P2 or P3 keeps its number. Urgent, Highest, Critical and High are
   * P1, Medium is P2, and Low and Lowest are P3, ignoring case and spaces. Anything else has none.
   */
  static of(value: string): Priority | null {
    const rank = prefixPattern.exec(value)?.groups?.['rank'];
    const name = value.replace(/\s+/gu, '').toLowerCase();
    return ranked.get(rank ?? '') ?? named.get(name) ?? null;
  }

  /**
   * What the owner chose for a value, or what the default rule gives it when they chose nothing.
   */
  static chosenOr(props: {
    rawValue: string;
    choice: PriorityChoice | null | undefined;
  }): Priority | null {
    if (props.choice === null || props.choice === undefined) {
      return PriorityDefaults.of(props.rawValue);
    }
    return props.choice === 'none' ? null : props.choice;
  }

  /**
   * Only what a label's own `P1`, `P2` or `P3` prefix says, which is how a GitHub issue's
   * priority reads while its organization has chosen no priority field.
   */
  static ofLabel(label: string): Priority | null {
    return ranked.get(labelPattern.exec(label)?.groups?.['rank'] ?? '') ?? null;
  }
}
