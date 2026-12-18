import type { MissionMemory } from '@good-ground-collective/agentic-communication-standards';
import { describe, expect, it } from 'vitest';

import { RecallFixtures } from '#src/__tests__/support/recall-fixtures/recall-fixtures.js';
import { RecallText } from '#src/services/tool-server/recall/recall-text.js';

type Note = MissionMemory['notes'][number];

const fetchedAt = '2026-12-05T10:00:00.000Z';

const decision: Note = {
  ...RecallFixtures.OBSERVATION,
  kind: 'decision',
  question: 'Which store?',
  choice: 'Files.',
};

class TextCases {
  /** The reply for a copy of `notes` fetched `seconds` seconds before it is read. */
  static found(props: { notes: Note[]; seconds?: number }): string {
    return RecallText.found({
      memory: { scope: RecallFixtures.SCOPE, notes: props.notes },
      fetchedAt,
      now: new Date(Date.parse(fetchedAt) + (props.seconds ?? 12) * 1000),
    });
  }
}

describe('RecallText places', () => {
  it('writes an initiative as its project', () => {
    expect(
      RecallText.notFetchedYet({
        repository: 'acme',
        kind: 'initiative',
        id: '3',
      }),
    ).toContain('initiative acme/projects/3');
  });

  it('writes a scope with no repository as its kind and id', () => {
    expect(
      RecallText.notFetchedYet({ repository: '', kind: 'epic', id: 'ABC-1' }),
    ).toContain('epic ABC-1');
  });
});

describe('RecallText notes', () => {
  it('leaves out a decision reason that was not given', () => {
    const text = TextCases.found({ notes: [decision] });

    expect(text).toContain('> choice: Files.');
    expect(text).not.toContain('reason');
  });

  it('writes a problem that is not fixed with fixed: false', () => {
    const problem: Note = {
      ...RecallFixtures.OBSERVATION,
      kind: 'problem',
      whatBroke: 'The relay hung.',
      tried: 'A restart.',
      fixed: false,
      area: 'relay',
    };

    expect(TextCases.found({ notes: [problem] })).toContain('> fixed: false');
  });

  it('prefixes every line of a field that spans lines', () => {
    const text = TextCases.found({
      notes: [{ ...decision, choice: 'First line.\nSecond line.' }],
    });

    expect(text).toContain('> choice: First line.\n> Second line.');
  });

  it('leaves out the ticket of a note that has none', () => {
    const text = TextCases.found({ notes: [{ ...decision, ticket: null }] });

    expect(text).not.toContain(', ticket');
  });
});

describe('RecallText ages', () => {
  it.each([
    [90, '1 minute ago'],
    [7_200, '2 hours ago'],
    [259_200, '3 days ago'],
  ])('writes %i seconds as %s', (seconds, expected) => {
    expect(TextCases.found({ notes: [], seconds })).toContain(
      `fetched ${expected}`,
    );
  });
});
