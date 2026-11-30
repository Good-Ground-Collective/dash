import { describe, expect, it } from 'vitest';

import {
  type EventData,
  NeedsYouEvents,
} from '#src/push/__tests__/support/needs-you-events.ts';
import { notificationBodyLimit } from '#src/push/definitions/push-limits/push-limits.ts';
import { NeedsYouNotifications } from '#src/push/services/needs-you-notifications/needs-you-notifications.ts';

const webOrigin = 'https://dash.example.com';

class Worded {
  static of(data: EventData) {
    return NeedsYouNotifications.from({ data, webOrigin });
  }
}

describe('NeedsYouNotifications for a question', () => {
  it('names the agent that reports, carries the question and opens Dash', () => {
    expect(Worded.of(NeedsYouEvents.needsInput())).toEqual({
      title: 'Studio Mac',
      body: 'Which database should the migration target?',
      url: 'https://dash.example.com/',
    });
  });

  it('names the subagent that asked in place of the session', () => {
    const notification = Worded.of(
      NeedsYouEvents.needsInput({ agentId: 'code-reviewer' }),
    );

    expect(notification.title).toBe('code-reviewer');
  });

  it('still names an agent when its session has no state', () => {
    const notification = Worded.of(NeedsYouEvents.needsInput({ where: null }));

    expect(notification.title).toBe('An agent');
  });

  it('says the agent is waiting when it asked no question', () => {
    const notification = Worded.of(
      NeedsYouEvents.needsInput({ question: null }),
    );

    expect(notification.body).toBe('Waiting for your input');
  });

  it('keeps a question that fits as it is, spaced on one line', () => {
    const notification = Worded.of(
      NeedsYouEvents.needsInput({
        question: { text: '  Ship it?\n\nOr   wait?  ' },
      }),
    );

    expect(notification.body).toBe('Ship it? Or wait?');
  });

  it('trims a long question to the limit with an ellipsis', () => {
    const notification = Worded.of(
      NeedsYouEvents.needsInput({
        question: { text: `${'word '.repeat(100)}end` },
      }),
    );

    expect(Array.from(notification.body)).toHaveLength(notificationBodyLimit);
    expect(notification.body.endsWith('word…')).toBe(true);
  });

  it('never cuts a character in half', () => {
    const notification = Worded.of(
      NeedsYouEvents.needsInput({
        question: { text: '🙂'.repeat(notificationBodyLimit * 2) },
      }),
    );

    expect(Array.from(notification.body)).toHaveLength(notificationBodyLimit);
    expect(notification.body).toBe(
      `${'🙂'.repeat(notificationBodyLimit - 1)}…`,
    );
  });
});

describe('NeedsYouNotifications for a session that stopped responding', () => {
  it('names the agent and says it stopped', () => {
    const notification = Worded.of(
      NeedsYouEvents.needsInput({ kind: 'stopped_responding', question: null }),
    );

    expect(notification).toEqual({
      title: 'Studio Mac',
      body: 'Stopped responding',
      url: 'https://dash.example.com/',
    });
  });
});

describe('NeedsYouNotifications for an orphaned objective', () => {
  const orphaned = {
    id: crypto.randomUUID(),
    kind: 'orphaned_objective',
    objective: { nodeId: 'node-1', title: 'Launch the beta' },
    openedAt: '2026-11-27T09:30:00.000Z',
    resolvedAt: null,
  };

  it('carries the objective title', () => {
    expect(Worded.of(orphaned)).toEqual({
      title: 'Objective needs a decision',
      body: 'Launch the beta',
      url: 'https://dash.example.com/',
    });
  });

  it('says so plainly when the objective has no title', () => {
    const notification = Worded.of({
      ...orphaned,
      objective: { nodeId: 'node-1', title: null },
    });

    expect(notification.body).toBe('An objective needs your attention');
  });
});

describe('NeedsYouNotifications for anything else', () => {
  it.each([
    ['an unrecognised kind', { id: 'x', kind: 'budget_exceeded' }],
    ['no kind', { id: 'x' }],
    ['a kind that is not text', { kind: 7 }],
    ['data that is not an object', 'oops'],
    ['no data', null],
  ])('still notifies for %s', (_label, data) => {
    expect(Worded.of(data)).toEqual({
      title: 'Dash',
      body: 'Something needs you',
      url: 'https://dash.example.com/',
    });
  });

  it('reads a known kind whose other fields are malformed without throwing', () => {
    const notification = Worded.of({
      kind: 'needs_input',
      question: 'not an object',
      where: 4,
      agentId: ['x'],
    });

    expect(notification).toEqual({
      title: 'An agent',
      body: 'Waiting for your input',
      url: 'https://dash.example.com/',
    });
  });
});
