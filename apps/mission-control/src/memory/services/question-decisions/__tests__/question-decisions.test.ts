import { beforeEach, describe, expect, it } from 'vitest';

import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { InMemoryMissionNotes } from '#src/memory/__tests__/support/in-memory-mission-notes.ts';
import { QuestionDecisionFixtures as fixtures } from '#src/memory/__tests__/support/question-decision-fixtures.ts';
import { StoredQuestionDecisions } from '#src/memory/services/question-decisions/question-decisions.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let notes: InMemoryMissionNotes;
let decisions: StoredQuestionDecisions;
let published: LiveEvent[];

const epic = {
  workspaceId: foundingWorkspaceId,
  repository: 'acme/widgets',
  scopeKind: 'epic',
  scopeId: '978',
} as const;

beforeEach(() => {
  notes = new InMemoryMissionNotes();
  published = [];
  const liveEvents = new InProcessLiveEvents();
  liveEvents.subscribe((event) => published.push(event));
  decisions = new StoredQuestionDecisions({ notes, liveEvents });
});

describe('filing a decision from an answer', () => {
  it('stores a decision for a keepDecision part', async () => {
    const message = fixtures.question();

    await decisions.keepFromAnswer(
      fixtures.request(message, fixtures.answers(['In memory'])),
    );

    const [note] = await notes.listForScope(epic);
    expect(note).toMatchObject({
      kind: 'decision',
      fields: {
        question: fixtures.CACHE_QUESTION,
        choice: 'In memory',
      },
      author: { kind: 'owner', answeredIn: 'dash', questionId: message.id },
      questionId: message.id,
      questionIndex: 0,
      reportedBy: null,
    });
  });

  it('files under the epic link with the question ticket', async () => {
    const message = fixtures.question();

    await decisions.keepFromAnswer(
      fixtures.request(message, fixtures.answers(['On disk'])),
    );

    expect(await notes.listForScope(epic)).toMatchObject([
      { ticketRef: 'acme/widgets#12' },
    ]);
    expect(notes.size()).toBe(1);
  });

  it('files under the initiative when there is no epic', async () => {
    const message = fixtures.question({ initiative: 'acme/projects/900' });

    await decisions.keepFromAnswer(
      fixtures.request(message, fixtures.answers(['On disk'])),
    );

    expect(
      await notes.listForScope({
        workspaceId: foundingWorkspaceId,
        repository: 'acme',
        scopeKind: 'initiative',
        scopeId: '900',
      }),
    ).toHaveLength(1);
  });

  it('reads an old owner/repo#N initiative link as a Project', async () => {
    const message = fixtures.question({ initiative: 'acme/widgets#900' });

    await decisions.keepFromAnswer(
      fixtures.request(message, fixtures.answers(['On disk'])),
    );

    expect(
      await notes.listForScope({
        workspaceId: foundingWorkspaceId,
        repository: 'acme',
        scopeKind: 'initiative',
        scopeId: '900',
      }),
    ).toHaveLength(1);
  });
});

describe('what a decision keeps', () => {
  it('joins multi-select labels', async () => {
    const message = fixtures.question();

    await decisions.keepFromAnswer(
      fixtures.request(message, fixtures.answers(['In memory', 'On disk'])),
    );

    expect(await notes.listForScope(epic)).toMatchObject([
      { fields: { choice: 'In memory, On disk' } },
    ]);
  });

  it('keeps the free text as the reason', async () => {
    const message = fixtures.question();

    await decisions.keepFromAnswer(
      fixtures.request(
        message,
        fixtures.answers(['In memory'], 'Restarts are rare.'),
      ),
    );

    expect(await notes.listForScope(epic)).toMatchObject([
      { fields: { choice: 'In memory', reason: 'Restarts are rare.' } },
    ]);
  });

  it('matches an answer by position when its question text differs', async () => {
    const message = fixtures.question();

    await decisions.keepFromAnswer(
      fixtures.request(message, [
        { question: 'Reworded', selected: ['On disk'] },
      ]),
    );

    expect(await notes.listForScope(epic)).toMatchObject([
      { fields: { choice: 'On disk' } },
    ]);
  });

  it('stores nothing new when the same answer is made again', async () => {
    const request = fixtures.request(
      fixtures.question(),
      fixtures.answers(['In memory']),
    );

    await decisions.keepFromAnswer(request);
    await decisions.keepFromAnswer(request);

    expect(notes.size()).toBe(1);
  });
});

describe('matching answers to the parts they answer', () => {
  it('keeps each answer for two parts that ask the same question', async () => {
    const message = fixtures.question();
    const [first] = message.payload.questions;
    if (first === undefined) throw new Error('The fixture asks a question');
    message.payload.questions = [first, { ...first }];

    await decisions.keepFromAnswer(
      fixtures.request(message, [
        { question: first.question, selected: ['In memory'] },
        { question: first.question, selected: ['On disk'] },
      ]),
    );

    const notesStored = await notes.listForScope(epic);
    const choiceAt = (index: number) =>
      notesStored.find((note) => note.questionIndex === index)?.fields;
    expect(notesStored).toHaveLength(2);
    expect(choiceAt(0)).toMatchObject({ choice: 'In memory' });
    expect(choiceAt(1)).toMatchObject({ choice: 'On disk' });
  });

  it('keeps free text alone as the choice, with no reason', async () => {
    const message = fixtures.question();

    await decisions.keepFromAnswer(
      fixtures.request(message, [
        {
          question: fixtures.CACHE_QUESTION,
          selected: [],
          other: 'Use Redis',
        },
      ]),
    );

    const [note] = await notes.listForScope(epic);
    expect(note?.fields).toEqual({
      question: fixtures.CACHE_QUESTION,
      choice: 'Use Redis',
    });
  });
});

describe('answers that make no decision', () => {
  it('skips a part without keepDecision', async () => {
    const message = fixtures.question();
    const [first] = message.payload.questions;
    if (first === undefined) throw new Error('The fixture asks a question');
    first.keepDecision = false;

    await decisions.keepFromAnswer(
      fixtures.request(message, fixtures.answers(['In memory'])),
    );

    expect(notes.size()).toBe(0);
  });

  it('skips a skipped part and keeps the part after it', async () => {
    const message = fixtures.withUnkeptPart(fixtures.question());
    const [, second] = message.payload.questions;
    if (second === undefined) throw new Error('The fixture asks two parts');
    second.keepDecision = true;

    await decisions.keepFromAnswer(
      fixtures.request(message, [
        { question: fixtures.CACHE_QUESTION, selected: [] },
        { question: second.question, selected: ['On disk'] },
      ]),
    );

    expect(await notes.listForScope(epic)).toMatchObject([
      { questionIndex: 1 },
    ]);
    expect(notes.size()).toBe(1);
  });

  it('skips a question with no epic or initiative', async () => {
    const message = fixtures.question({ ticket: 'acme/widgets#12' });

    await decisions.keepFromAnswer(
      fixtures.request(message, fixtures.answers(['In memory'])),
    );

    expect(notes.size()).toBe(0);
  });

  it('skips a permission ask', async () => {
    const message = fixtures.question();
    message.payload.permission = {
      tool: 'Bash',
      command: 'ls',
      cwd: '/tmp',
      expiresAt: '2026-12-04T09:40:00Z',
    };

    await decisions.keepFromAnswer(
      fixtures.request(message, fixtures.answers(['In memory'])),
    );

    expect(notes.size()).toBe(0);
  });
});

describe('filing a decision from an answer given in the terminal', () => {
  const routed = () => {
    const message = fixtures.question();
    const [first] = message.payload.questions;
    if (first === undefined) throw new Error('The fixture asks a question');
    first.keepDecision = false;
    message.payload.toolUseId = 'toolu_01ABC123';
    return message;
  };
  const inTerminal = (message: ReturnType<typeof routed>) => ({
    ...fixtures.request(message, fixtures.answers(['On disk'])),
    answeredIn: 'terminal' as const,
  });

  it('keeps a part that is not marked keepDecision, authored in the terminal', async () => {
    const message = routed();

    await decisions.keepFromAnswer(inTerminal(message));

    expect(await notes.listForScope(epic)).toMatchObject([
      {
        fields: { choice: 'On disk' },
        author: {
          kind: 'owner',
          answeredIn: 'terminal',
          questionId: message.id,
        },
      },
    ]);
  });

  it('keeps nothing for a question that was not a routed AskUserQuestion', async () => {
    const message = routed();
    delete message.payload.toolUseId;

    await decisions.keepFromAnswer(inTerminal(message));

    expect(notes.size()).toBe(0);
  });

  it('keeps nothing for a part not marked keepDecision when the answer came in Dash', async () => {
    await decisions.keepFromAnswer({
      ...inTerminal(routed()),
      answeredIn: 'dash',
    });

    expect(notes.size()).toBe(0);
  });
});

describe('announcing a kept decision', () => {
  it('announces mission.notes-changed to the workspace with the scope key', async () => {
    await decisions.keepFromAnswer(
      fixtures.request(fixtures.question(), fixtures.answers(['In memory'])),
    );

    expect(published).toEqual([
      {
        type: 'mission.notes-changed',
        audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
        data: { repository: 'acme/widgets', kind: 'epic', id: '978' },
      },
    ]);
  });

  it('announces nothing when the same answer is made again', async () => {
    const request = fixtures.request(
      fixtures.question(),
      fixtures.answers(['In memory']),
    );
    await decisions.keepFromAnswer(request);
    published.length = 0;

    await decisions.keepFromAnswer(request);

    expect(published).toEqual([]);
  });
});
