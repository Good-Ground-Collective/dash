import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  type EventData,
  NeedsYouEvents,
  reporterId,
} from '#src/push/__tests__/support/needs-you-events.ts';
import { ExpectedContext } from '#src/push/__tests__/support/expected-context.ts';
import {
  notificationBodyLimit,
  notificationTitleLimit,
} from '#src/push/definitions/push-limits/push-limits.ts';
import { foundingWorkspaceId as workspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { NeedsYouNotifications } from '#src/push/services/needs-you-notifications/needs-you-notifications.ts';

const webOrigin = 'https://dash.example.com';
const homeUrl = `${webOrigin}/?needsYou=open&workspace=${workspaceId}`;

class Worded {
  static of(data: EventData) {
    return NeedsYouNotifications.from({ data, webOrigin, workspaceId });
  }

  static reporter(reporterName: string) {
    return {
      harness: 'claude-code',
      machine: 'studio-mac',
      benchId: 'studio-mac',
      reporterName,
      hue: 'blue' as const,
    };
  }
}

describe('NeedsYouNotifications for a question', () => {
  it('names the agent that reports, carries the question and opens Dash', () => {
    const item = NeedsYouEvents.item();

    expect(Worded.of(NeedsYouEvents.needsInput(item))).toEqual({
      title: 'Studio Mac',
      body: 'Which database should the migration target?',
      url: `https://dash.example.com/agents?reportedBy=${reporterId}&session=session-1&needsYou=open&workspace=${workspaceId}`,
      ...ExpectedContext.asked(item.id),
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

  it('carries only the line that asks, without its Markdown', () => {
    const notification = Worded.of(
      NeedsYouEvents.needsInput({
        question: { text: '  Call   **it** x?\n\n- **Yes** works' },
      }),
    );

    expect(notification.body).toBe('Call it x?');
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

describe('NeedsYouNotifications titles', () => {
  const pushMessageLimitBytes = 4096;

  it.each([
    ['a subagent id', { agentId: 'a'.repeat(5000) }],
    [
      'a reporter name',
      { agentId: null, where: Worded.reporter('r'.repeat(5000)) },
    ],
    ['emoji', { agentId: '🙂'.repeat(5000) }],
  ])('cuts a very long %s to the limit with an ellipsis', (_label, item) => {
    const notification = Worded.of(NeedsYouEvents.needsInput(item));

    expect(Array.from(notification.title)).toHaveLength(notificationTitleLimit);
    expect(notification.title.endsWith('…')).toBe(true);
  });

  it('keeps the whole payload far under a push message even with the longest body', () => {
    const notification = Worded.of(
      NeedsYouEvents.needsInput({
        agentId: '🙂'.repeat(5000),
        where: Worded.reporter('🙂'.repeat(5000)),
        question: { text: '🙂'.repeat(5000) },
      }),
    );

    expect(Array.from(notification.body)).toHaveLength(notificationBodyLimit);
    expect(Buffer.byteLength(JSON.stringify(notification))).toBeLessThan(
      pushMessageLimitBytes,
    );
  });

  it('names an agent by a very long reporter name within the limit', () => {
    const notification = Worded.of(
      NeedsYouEvents.needsInput({
        question: null,
        agentId: null,
        where: Worded.reporter('  long   name '.repeat(500)),
      }),
    );

    expect(Array.from(notification.title).length).toBeLessThanOrEqual(
      notificationTitleLimit,
    );
    expect(notification.title.endsWith('…')).toBe(true);
  });

  it('collapses whitespace in a title', () => {
    const notification = Worded.of(
      NeedsYouEvents.needsInput({ agentId: '  code \n reviewer ' }),
    );

    expect(notification.title).toBe('code reviewer');
  });
});

describe('NeedsYouNotifications for a major break', () => {
  const broken = {
    id: crypto.randomUUID(),
    kind: 'major_break',
    workflow: {
      repository: 'acme/lps-api',
      name: 'Deploy to staging',
      branch: 'main',
      runNumber: 12,
      runUrl: 'https://github.com/acme/lps-api/actions/runs/12',
    },
    openedAt: '2026-12-01T09:30:00.000Z',
    resolvedAt: null,
  };

  it('names the repository and the workflow', () => {
    expect(Worded.of(broken)).toEqual({
      title: 'Workflow failing',
      body: 'acme/lps-api · Deploy to staging',
      url: homeUrl,
      ...ExpectedContext.of({ id: broken.id, kind: 'major_break' }),
    });
  });
});

describe('NeedsYouNotifications for a mention', () => {
  const mentioned = {
    id: crypto.randomUUID(),
    kind: 'mention',
    mention: {
      provider: 'github',
      author: 'Grace Example',
      excerpt: 'Could you review the cart change before Friday?',
      url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
      subject: 'acme-widgets/storefront#3 Fix the cart',
      urgency: 4,
    },
    openedAt: '2026-12-01T09:30:00.000Z',
    resolvedAt: null,
  };

  it('names who mentioned the person and what they wrote', () => {
    expect(Worded.of(mentioned)).toEqual({
      title: 'Mentioned by Grace Example',
      body: 'Could you review the cart change before Friday?',
      url: homeUrl,
      ...ExpectedContext.of({ id: mentioned.id, kind: 'mention' }),
    });
    expect(Worded.of(mentioned)).not.toHaveProperty('answer');
    expect(Worded.of(mentioned)).not.toHaveProperty('expiresAt');
  });
});

describe('NeedsYouNotifications for anything else', () => {
  it.each([
    [
      'an unrecognised kind',
      { id: 'x', kind: 'budget_exceeded' },
      ExpectedContext.of({ id: 'x', kind: 'budget_exceeded' }),
    ],
    ['no kind', { id: 'x' }, { itemId: 'x', collapseId: 'x' }],
    ['a kind that is not text', { kind: 7 }, {}],
    ['data that is not an object', 'oops', {}],
    ['no data', null, {}],
  ])('still notifies for %s', (_label, data, context) => {
    expect(Worded.of(data)).toEqual({
      title: 'Dash',
      body: 'Something needs you',
      url: homeUrl,
      category: 'NEEDS_YOU',
      ...context,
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
      url: homeUrl,
      category: 'NEEDS_YOU',
      kind: 'needs_input',
      threadId: 'needs_input',
    });
  });
});

/** What an ask carries of its artifacts in a `needs-you.opened` event. */
interface ArtifactAsk {
  artifacts?: {
    variants: { key: string; thumbnails: { compact?: string } }[];
  }[];
}

class ArtifactAsks {
  static thumbnail(letter: string) {
    return `https://artifacts.example.com/t/${letter.repeat(64)}.png`;
  }

  static variant(compact: string | null) {
    return { key: 'a', thumbnails: compact === null ? {} : { compact } };
  }

  static asking(asks: ArtifactAsk[]): EventData {
    return z.json().parse({ ...NeedsYouEvents.item(), asks });
  }
}

describe('NeedsYouNotifications for a question about artifacts', () => {
  const { asking, thumbnail, variant } = ArtifactAsks;

  it('shows the compact thumbnail of the first variant as the image', () => {
    const notification = Worded.of(
      asking([
        {
          artifacts: [
            {
              variants: [variant(thumbnail('a')), variant(thumbnail('b'))],
            },
          ],
        },
      ]),
    );

    expect(notification.image).toBe(thumbnail('a'));
  });

  it('takes the first question that has artifacts', () => {
    const notification = Worded.of(
      asking([
        {},
        { artifacts: [{ variants: [variant(thumbnail('c'))] }] },
        { artifacts: [{ variants: [variant(thumbnail('d'))] }] },
      ]),
    );

    expect(notification.image).toBe(thumbnail('c'));
  });

  it('carries no image when the first variant has no compact thumbnail', () => {
    const notification = Worded.of(
      asking([
        {
          artifacts: [{ variants: [variant(null), variant(thumbnail('b'))] }],
        },
      ]),
    );

    expect(notification).not.toHaveProperty('image');
  });

  it('carries no image for a question without artifacts, or a thumbnail that is no URL', () => {
    expect(Worded.of(NeedsYouEvents.needsInput())).not.toHaveProperty('image');
    expect(
      Worded.of(
        asking([{ artifacts: [{ variants: [variant('not a url')] }] }]),
      ),
    ).not.toHaveProperty('image');
  });

  it('carries no image for a kind other than a question', () => {
    const notification = Worded.of({
      kind: 'mention',
      asks: [{ artifacts: [{ variants: [variant(thumbnail('a'))] }] }],
    });

    expect(notification).not.toHaveProperty('image');
  });
});

describe('NeedsYouNotifications urls', () => {
  it('encodes a session id that is not url safe', () => {
    const notification = Worded.of(
      NeedsYouEvents.needsInput({ sessionId: 'a b&c' }),
    );

    expect(notification.url).toBe(
      `https://dash.example.com/agents?reportedBy=${reporterId}&session=a+b%26c&needsYou=open&workspace=${workspaceId}`,
    );
  });

  it('opens the Needs you panel on Home for an item with no session', () => {
    const notification = Worded.of({ kind: 'needs_input', id: 'x' });

    expect(notification.url).toBe(homeUrl);
  });
});
