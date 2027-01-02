import { describe, expect, it } from 'vitest';

import { PreparationPrompt } from '#src/tasks/missions/services/preparation-prompt/preparation-prompt.ts';

const epic = { scopeKind: 'epic', scopeId: '12' } as const;

const instructions = [
  'Read it and its tickets, then tell me what is missing.',
  "If it isn't clear enough to build, use the flight-rules new skill. If it needs tickets, use the flight-rules break-down-work skill, once for each epic that has none. If tickets block each other in a loop, propose a fix.",
  'Run those skills with allowHumanQuestions: true. Ask me here in the chat, not with ask_human.',
  "Write nothing to the tracker until I agree. Stop when the work is ready, and don't start the mission.",
];

describe('PreparationPrompt', () => {
  it('names the objective and its link and says how to prepare it', () => {
    expect(
      PreparationPrompt.of({
        scope: epic,
        url: 'https://github.com/acme/app/issues/12',
        otherRepositories: [],
      }),
    ).toBe(
      [
        'Get epic 12 ready for a mission: https://github.com/acme/app/issues/12',
        ...instructions,
      ].join('\n'),
    );
  });

  it('lists the other repositories of an initiative’s open epics', () => {
    expect(
      PreparationPrompt.of({
        scope: { scopeKind: 'initiative', scopeId: '2' },
        url: 'https://github.com/orgs/acme/projects/2',
        otherRepositories: ['acme/api', 'acme/web'],
      }),
    ).toBe(
      [
        'Get initiative 2 ready for a mission: https://github.com/orgs/acme/projects/2',
        'Its open epics are also in acme/api, acme/web.',
        ...instructions,
      ].join('\n'),
    );
  });

  it('ends with the notes it is given', () => {
    expect(
      PreparationPrompt.of({
        scope: epic,
        url: 'https://acme.atlassian.net/browse/APP-7',
        otherRepositories: [],
        notes: ['Name them in each ticket.'],
      })
        .split('\n')
        .at(-1),
    ).toBe('Name them in each ticket.');
  });

  it('titles the thread after what the chat prepares', () => {
    expect(PreparationPrompt.title(epic)).toBe('Prepare epic 12');
  });
});
