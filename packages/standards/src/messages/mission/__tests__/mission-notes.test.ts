import { describe, expect, it } from 'vitest';

import { MessageContract } from '#src/messages/__tests__/support/message-contract.js';
import {
  missionDecision,
  missionHandoff,
  missionObservation,
  missionProblem,
} from '#src/messages/mission/mission-notes.js';
import { MissionNoteText } from '#src/messages/mission/mission-note-text.js';

await MessageContract.describe(missionDecision);
await MessageContract.describe(missionProblem);
await MessageContract.describe(missionObservation);
await MessageContract.describe(missionHandoff);

describe('MissionNoteText', () => {
  it("counts a note's text fields together", () => {
    const note = { note: 'a'.repeat(200), usefulWhen: 'b'.repeat(250) };

    expect(MissionNoteText.length(note)).toBe(450);
    expect(MissionNoteText.length({ ...note, reason: 'c'.repeat(50) })).toBe(
      500,
    );
  });

  it('reports a 501-character note as too long', () => {
    const note = { note: 'a'.repeat(250), usefulWhen: 'b'.repeat(251) };

    expect(MissionNoteText.tooLong(note)).toBe(true);
    expect(
      MissionNoteText.tooLong({ ...note, usefulWhen: 'b'.repeat(250) }),
    ).toBe(false);
  });

  it('counts an emoji as two code units', () => {
    expect(MissionNoteText.length({ note: '🚀' })).toBe(2);
  });

  it('does not count a problem area or a ticket', () => {
    const problem = {
      whatBroke: 'a',
      tried: 'b',
      area: 'harness',
      ticket: 'acme/tracker#981',
    };

    expect(MissionNoteText.length(problem)).toBe(2);
  });
});

describe('mission notes', () => {
  const base = {
    sessionId: 'session-1',
    harness: 'claude-code',
    scope: { kind: 'epic', id: '979' },
  } as const;

  it('limits each text field to 500 characters in the schema', () => {
    const note = { ...base, note: 'a'.repeat(500), usefulWhen: 'b' };

    expect(missionObservation.payload.safeParse(note).success).toBe(true);
    expect(
      missionObservation.payload.safeParse({ ...note, note: 'a'.repeat(501) })
        .success,
    ).toBe(false);
  });

  it('carries no field that marks a decision as the owner', () => {
    expect(Object.keys(missionDecision.payload.keyof().enum).sort()).toEqual([
      'agentId',
      'agentType',
      'choice',
      'harness',
      'question',
      'reason',
      'replaces',
      'repository',
      'scope',
      'sessionId',
      'ticket',
    ]);
  });
});
