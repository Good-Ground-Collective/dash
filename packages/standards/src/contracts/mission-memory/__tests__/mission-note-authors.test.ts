import { describe, expect, it } from 'vitest';

import { MissionNoteAuthors } from '#src/contracts/mission-memory/mission-note-authors.js';

const questionId = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

describe('MissionNoteAuthors.label', () => {
  it('names a sub-agent by its type and the reporter', () => {
    expect(
      MissionNoteAuthors.label({
        kind: 'agent',
        reporterName: 'bench-1',
        harness: 'claude-code',
        sessionId: 'session-1',
        agentId: 'agent-7',
        agentType: 'code-reviewer',
      }),
    ).toBe('code-reviewer on bench-1');
  });

  it('names the main agent "agent" and the reporter', () => {
    expect(
      MissionNoteAuthors.label({
        kind: 'agent',
        reporterName: 'bench-1',
        harness: 'codex',
        sessionId: 'session-1',
        agentId: null,
        agentType: null,
      }),
    ).toBe('agent on bench-1');
  });

  it('names an owner who answered in Dash', () => {
    expect(
      MissionNoteAuthors.label({
        kind: 'owner',
        answeredIn: 'dash',
        questionId,
      }),
    ).toBe('the owner, in Dash');
  });

  it('names an owner who answered in the terminal', () => {
    expect(
      MissionNoteAuthors.label({
        kind: 'owner',
        answeredIn: 'terminal',
        questionId,
      }),
    ).toBe('the owner, in the terminal');
  });
});
