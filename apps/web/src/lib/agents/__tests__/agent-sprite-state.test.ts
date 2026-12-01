import { describe, expect, it } from 'vitest';
import { SampleAgentSessions } from '#lib/agents/__tests__/support/sample-agent-sessions.ts';
import { AgentSpriteState } from '#lib/agents/agent-sprite-state.ts';

const { session, subagent } = SampleAgentSessions;

describe('AgentSpriteState.ofSession', () => {
  it('shows a session that is reporting as working', () => {
    expect(AgentSpriteState.ofSession(session('a'))).toBe('working');
  });

  it('keeps a stale working session working, since it may report again', () => {
    const stale = session('a', { parent: { liveness: 'stale' } });

    expect(AgentSpriteState.ofSession(stale)).toBe('working');
  });

  it('shows a lost session as lost', () => {
    const lost = session('a', { parent: { liveness: 'lost' } });

    expect(AgentSpriteState.ofSession(lost)).toBe('lost');
  });

  it('shows a session whose status is question as needing you', () => {
    expect(
      AgentSpriteState.ofSession(
        session('a', { parent: { status: 'question' } }),
      ),
    ).toBe('needs-you');
  });

  it('does not show a blocked session as needing you', () => {
    expect(
      AgentSpriteState.ofSession(
        session('a', { parent: { status: 'blocked' } }),
      ),
    ).toBe('idle');
  });

  it('shows a session that holds an open question as needing you', () => {
    const asking = session('a', {
      parent: { status: 'waiting', question: { text: 'Which path?' } },
    });

    expect(AgentSpriteState.ofSession(asking)).toBe('needs-you');
  });

  it('shows a session as needing you while one of its subagents does', () => {
    const waiting = session('a', {
      subagents: [subagent('plan', { status: 'question' })],
    });

    expect(AgentSpriteState.ofSession(waiting)).toBe('needs-you');
  });

  it.each(['waiting', 'complete', 'failed', 'error'] as const)(
    'shows a session that is %s as idle',
    (status) => {
      expect(
        AgentSpriteState.ofSession(session('a', { parent: { status } })),
      ).toBe('idle');
    },
  );

  it('shows a session whose own turn finished but whose subagent is still working as working', () => {
    const background = session('a', {
      parent: { status: 'complete' },
      subagents: [subagent('worker')],
    });

    expect(AgentSpriteState.ofSession(background)).toBe('working');
  });
});

describe('AgentSpriteState.ofSession with subagents', () => {
  it('does not count a lost subagent as working while the session itself is live', () => {
    const parentOnly = session('a', {
      parent: { status: 'complete' },
      subagents: [subagent('worker', { liveness: 'lost' })],
    });

    expect(AgentSpriteState.ofSession(parentOnly)).toBe('idle');
  });

  it('still counts a stale subagent as working', () => {
    const background = session('a', {
      parent: { status: 'complete' },
      subagents: [subagent('worker', { liveness: 'stale' })],
    });

    expect(AgentSpriteState.ofSession(background)).toBe('working');
  });

  it('reads a session that only its subagents have reported from them', () => {
    const lost = session('a', {
      parent: null,
      subagents: [subagent('worker', { liveness: 'lost' })],
    });

    expect(AgentSpriteState.ofSession(lost)).toBe('lost');
  });
});
