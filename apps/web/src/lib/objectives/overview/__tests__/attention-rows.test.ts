import { describe, expect, it } from 'vitest';
import type { AttentionReason } from '#lib/api/objective-attention/objective-attention-contracts.ts';
import { AttentionRows } from '#lib/objectives/overview/attention-rows.ts';

/** A stuck ticket with the given reasons. */
class Stuck {
  static rows(reasons: AttentionReason[], ref = 'acme-labs/api#310') {
    return AttentionRows.of([
      {
        ticket: {
          id: 'I_1',
          title: 'Rate-limit sign-in attempts',
          url: 'https://github.com/acme-labs/api/issues/310',
          ref,
          epicTitle: 'Sign-in with passkeys',
        },
        reasons,
      },
    ]);
  }

  static pills(reasons: AttentionReason[], ref?: string) {
    return Stuck.rows(reasons, ref)[0]?.reasons.map(
      ({ label, tone }) => `${label} (${tone})`,
    );
  }
}

describe('AttentionRows', () => {
  it('names the ticket by its number, with its epic and tracker link', () => {
    expect(Stuck.rows([{ kind: 'idle', workingDays: 4 }])[0]).toMatchObject({
      ref: '#310',
      epicTitle: 'Sign-in with passkeys',
      href: 'https://github.com/acme-labs/api/issues/310',
      openName: 'Open #310 in the tracker',
    });
  });

  it('gives one pill per reason, each with its tone', () => {
    expect(
      Stuck.pills([
        { kind: 'blocked', by: [{ ref: 'acme-labs/api#1228' }] },
        { kind: 'overdue', days: 3 },
        { kind: 'idle', workingDays: 4 },
      ]),
    ).toEqual([
      'Blocked by #1228 (bad)',
      '3 days overdue (warn)',
      'Idle 4 working days (muted)',
    ]);
  });

  it('says one day in the singular', () => {
    expect(Stuck.pills([{ kind: 'overdue', days: 1 }])).toEqual([
      '1 day overdue (warn)',
    ]);
  });

  it('counts the blockers after the first', () => {
    const by = [1, 2, 3].map((number) => ({
      ref: `acme-labs/api#${String(number)}`,
    }));

    expect(Stuck.pills([{ kind: 'blocked', by }])).toEqual([
      'Blocked by #1 and 2 more (bad)',
    ]);
  });

  it('keeps the repository of a blocker from another one', () => {
    expect(
      Stuck.pills([{ kind: 'blocked', by: [{ ref: 'acme-labs/web#7' }] }]),
    ).toEqual(['Blocked by acme-labs/web#7 (bad)']);
  });

  it('keeps Jira keys whole', () => {
    expect(
      Stuck.pills([{ kind: 'blocked', by: [{ ref: 'OPS-2' }] }], 'OPS-4'),
    ).toEqual(['Blocked by OPS-2 (bad)']);
  });
});
