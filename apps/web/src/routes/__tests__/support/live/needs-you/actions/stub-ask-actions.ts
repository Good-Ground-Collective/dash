import type { StubSession } from '#support/live/needs-you/needs-you-items.ts';
import type { StubAskBody } from '#support/live/needs-you/stub-ask-dating.ts';

const reportedBy = '2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099';

const sessions = [
  {
    reportedBy,
    sessionId: 'session-ask-actions-41',
    reporterName: 'plover',
    benchId: 'mac-mini',
    harness: 'claude-code',
    hue: 'teal',
    machine: 'mac-mini',
  },
] satisfies StubSession[];

const actions = [
  {
    label: 'Open thread on #1085',
    url: 'https://github.com/example/dash/pull/1085#discussion_r41',
  },
  {
    label:
      'Reply on the pull request about the settings page layout and its long title',
    url: 'https://github.com/example/dash/pull/1086',
  },
];

const ask: StubAskBody = {
  context: 'Both threads need a look before I can merge.',
  actions,
  questions: [
    {
      question: 'Merge once the threads are resolved?',
      header: 'Merge',
      multiSelect: false,
      options: [{ label: 'Merge' }, { label: 'Wait' }],
    },
  ],
  blocking: true,
  questionId: 'c0000000-0000-4000-8000-000000000041',
};

/** The ask that carries action links, for the tests of the question card. */
export class StubAskActions {
  static readonly NAMES = ['ask-actions'] as const;

  static readonly ACTIONS = actions;

  static readonly SESSIONS = sessions;

  static asked() {
    return {
      'ask-actions': {
        sessionId: 'session-ask-actions-41',
        id: 'b0000000-0000-4000-8000-000000000041',
        agentId: 'plover',
        text: 'Merge once the threads are resolved?',
        asks: [ask],
      },
    };
  }
}
