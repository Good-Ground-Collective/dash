import type { TrackerSnapshot } from '@dash/integrations-core';
import { afterEach, describe, expect, it } from 'vitest';

import { LlmContextDocuments } from '#src/__tests__/support/llm-context-documents.ts';
import { Roadmaps } from '#src/__tests__/support/roadmaps.ts';
import { roadmap, TrackerJira } from '#src/__tests__/support/tracker-jira.ts';

const { context, document, marked } = LlmContextDocuments;

let jira: TrackerJira;

afterEach(async () => {
  await jira.stop();
});

class ReadMarks {
  /** The mark of each record of a read, by external id. */
  static of(snapshot: TrackerSnapshot) {
    return Object.fromEntries(
      [...snapshot.initiatives, ...snapshot.epics, ...snapshot.tickets].map(
        ({ externalId, sandbox }) => [externalId, sandbox],
      ),
    );
  }
}

describe('sandbox marks read from Jira', () => {
  it('reads the mark of the idea, the epic and each ticket, and null for the rest', async () => {
    jira = await TrackerJira.start(
      Roadmaps.with({
        idea: { description: marked('host') },
        epic: { description: marked('container') },
      }).map((issue) =>
        issue.key === 'DL-20'
          ? { ...issue, description: marked('host') }
          : issue,
      ),
    );

    const snapshot = await jira.tracker(['IDEA-1']).read();

    expect(ReadMarks.of(snapshot)).toEqual({
      '10001': 'host',
      '10010': 'container',
      '10011': null,
      '10020': 'host',
      '10021': null,
      '10022': null,
    });
  });

  it('reads every record when one ticket’s description can’t be read', async () => {
    jira = await TrackerJira.start(
      roadmap.map((issue) => {
        if (issue.key === 'DL-20') {
          return { ...issue, description: 'not a document' };
        }
        return issue.key === 'DL-21'
          ? { ...issue, description: document(context('sandbox: host')) }
          : issue;
      }),
    );

    const snapshot = await jira.tracker(['IDEA-1']).read();

    expect(ReadMarks.of(snapshot)).toMatchObject({
      '10020': null,
      '10021': 'host',
    });
    expect(snapshot.tickets).toHaveLength(3);
  });
});
