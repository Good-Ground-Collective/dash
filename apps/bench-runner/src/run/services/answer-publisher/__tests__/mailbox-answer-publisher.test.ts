import {
  MailboxTaskArtifactPublisher,
  type TaskArtifactPublisher,
} from '@good-ground-collective/dash-hooks/task-runtime';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { StartLines } from '#src/protocol/__tests__/support/start-lines.ts';
import { DashMailbox } from '#src/run/__tests__/support/dash-mailbox.ts';
import { MailboxAnswerPublisher } from '#src/run/services/answer-publisher/mailbox-answer-publisher.ts';

const starts = new StartLines();
let dash: DashMailbox;

beforeEach(async () => {
  dash = await DashMailbox.create();
});

afterEach(async () => {
  await dash.remove();
});

class Publishing {
  static subject(waitLimitMs = 5_000): MailboxAnswerPublisher {
    return new MailboxAnswerPublisher({
      publisher: new MailboxTaskArtifactPublisher({
        pollIntervalMs: 20,
        waitLimitMs,
      }),
      mailboxRoot: dash.root,
      titleLimit: 200,
      contentLimitBytes: 2 * 1024 * 1024,
    });
  }

  static publish(
    overrides: Parameters<StartLines['text']>[0] = {},
    answer = '# Answer\n\nIt works.',
    waitLimitMs?: number,
  ) {
    return Publishing.subject(waitLimitMs).publish({
      start: starts.parsed(overrides),
      sessionId: DashMailbox.SESSION,
      answer,
      signal: new AbortController().signal,
    });
  }
}

describe('MailboxAnswerPublisher', () => {
  it('writes an owner document with the task links and the answer', async () => {
    const pending = Publishing.publish({
      links: { initiative: 'I-1', epic: '#1032', ticket: '#1065' },
      repository: 'acme/widgets',
    });
    const [envelope] = await dash.untilEnvelopes('agent.artifact');
    await dash.accept({
      artifactId: String(envelope?.payload['artifactId']),
      version: 1,
    });

    const line = await pending;

    expect(line).toEqual({
      type: 'artifact',
      artifactId: envelope?.payload['artifactId'],
      version: 1,
      verdict: 'accepted',
    });
    expect(envelope?.payload).toMatchObject({
      kind: 'document',
      audience: 'owner',
      title: 'How does the lease work?',
      links: {
        initiative: 'I-1',
        epic: '#1032',
        ticket: '#1065',
        repository: 'acme/widgets',
      },
    });
  });

  it('reports a refused version as rejected', async () => {
    const pending = Publishing.publish();
    const [envelope] = await dash.untilEnvelopes('agent.artifact');
    await dash.refuse({
      artifactId: String(envelope?.payload['artifactId']),
      version: 1,
    });

    expect((await pending).verdict).toBe('rejected');
  });

  it('reports queued when Dash has not decided', async () => {
    const line = await Publishing.publish({}, 'Answer', 0);

    expect(line.verdict).toBe('queued');
  });
});

describe('MailboxAnswerPublisher titles and content', () => {
  it('shortens a long multi-line question to a title of at most 200 characters', async () => {
    const question = `${'word '.repeat(60)}\n\nend`;
    await Publishing.publish({ question }, 'Answer', 0);

    const [envelope] = await dash.untilEnvelopes('agent.artifact');
    const title = String(envelope?.payload['title']);

    expect(title).toHaveLength(200);
    expect(title).not.toContain('\n');
    expect(title.endsWith('…')).toBe(true);
  });

  it('titles an answer to a blank question', async () => {
    await Publishing.publish({ question: '   ' }, 'Answer', 0);

    const [envelope] = await dash.untilEnvelopes('agent.artifact');

    expect(envelope?.payload['title']).toBe('Research answer');
  });

  it('cuts an answer over 2 MiB on a character boundary before it is published', async () => {
    const markdowns: string[] = [];
    const publisher: TaskArtifactPublisher = {
      publishDocument: (request) => {
        markdowns.push(request.markdown);
        return Promise.resolve({
          artifactId: 'artifact-1',
          version: 1,
          verdict: 'queued',
        });
      },
    };
    const limit = 2 * 1024 * 1024;
    const answer = `a${'é'.repeat(limit)}`;

    await new MailboxAnswerPublisher({
      publisher,
      mailboxRoot: dash.root,
      titleLimit: 200,
      contentLimitBytes: limit,
    }).publish({
      start: starts.parsed(),
      sessionId: DashMailbox.SESSION,
      answer,
      signal: new AbortController().signal,
    });

    const [markdown = ''] = markdowns;
    expect(Buffer.byteLength(markdown)).toBeLessThanOrEqual(limit);
    expect(markdown.length).toBeGreaterThan(0);
    expect(answer.startsWith(markdown)).toBe(true);
    expect(markdown).not.toContain('\uFFFD');
  });

  it.each([0, -1])('rejects a title limit of %s', (titleLimit) => {
    expect(
      () =>
        new MailboxAnswerPublisher({
          publisher: new MailboxTaskArtifactPublisher(),
          mailboxRoot: dash.root,
          titleLimit,
          contentLimitBytes: 1,
        }),
    ).toThrow();
  });
});
