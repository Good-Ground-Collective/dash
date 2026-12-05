import type { StubAgentNeedsYouItem, StubSession } from './needs-you-items.ts';

/** The full question an agent asked through its mailbox. */
export interface StubNeedsYouAsk {
  context: string;
  links?: {
    repository?: string;
    branch?: string;
    ticket?: string;
    pullRequest?: string;
  };
  questions: {
    question: string;
    header: string;
    multiSelect: boolean;
    options: { label: string; description?: string; preview?: string }[];
    recommended?: string;
  }[];
  blocking: boolean;
  questionId: string;
  answerable: boolean;
}

/** An agent item whose mailbox question reached Mission Control. */
export type StubAskNeedsYouItem = StubAgentNeedsYouItem & {
  ask: StubNeedsYouAsk;
};

const layoutAsk: StubNeedsYouAsk = {
  context:
    'Each session now carries its bench, harness and current tool. Before I build the list I need two calls from you:\n\n- A dense table fits about 20 rows on a laptop; cards fit about 8.\n- The `Tool` column is new, so it can go if it is **noise**.',
  links: {
    repository: 'dash',
    branch: 'feat/109-bench-sessions',
    ticket: '#109',
    pullRequest: '#412',
  },
  questions: [
    {
      question: 'Which layout should the Benches page use for sessions?',
      header: 'Layout',
      multiSelect: false,
      options: [
        {
          label: 'Dense table',
          description: 'You scan sessions on a laptop most of the day.',
          preview:
            'SESSIONS            6 live\n● otter    dash      Edit\n● heron    flight-r  Bash',
        },
        {
          label: 'Grouped by bench',
          description: 'Reads better on a phone, fewer rows.',
          preview: 'mac-mini · 3\n ┌ otter  dash  Edit\n ├ heron  fl-r  Bash',
        },
      ],
      recommended: 'Dense table',
    },
    {
      question: 'Which columns should it show?',
      header: 'Columns',
      multiSelect: true,
      options: [
        { label: 'Tool' },
        { label: 'Branch' },
        { label: 'Tokens' },
        { label: 'Started' },
      ],
    },
  ],
  blocking: true,
  questionId: 'c0000000-0000-4000-8000-000000000012',
  answerable: true,
};

const bannerAsk: StubNeedsYouAsk = {
  context:
    'The merge policy file needs a name. <img src=x onerror=alert(1)> Tooling already reads _.github/_, so see [the policy](https://example.com/merge-policy.md).',
  links: { repository: 'flight-rules', ticket: '#388' },
  questions: [
    {
      question: 'Call it .github/merge-policy.yml?',
      header: 'Policy file',
      multiSelect: false,
      options: [{ label: 'Yes' }, { label: 'No' }],
    },
  ],
  blocking: false,
  questionId: 'c0000000-0000-4000-8000-000000000013',
  answerable: true,
};

const repeatedAsk: StubNeedsYouAsk = {
  context: 'The agent repeated itself.',
  questions: [
    {
      question: 'Which one?',
      header: 'First',
      multiSelect: false,
      options: [
        { label: 'Same', description: 'first copy' },
        { label: 'Same', description: 'second copy' },
      ],
    },
    {
      question: 'Which one?',
      header: 'Second',
      multiSelect: false,
      options: [{ label: 'Alpha' }, { label: 'Beta' }],
    },
  ],
  blocking: false,
  questionId: 'c0000000-0000-4000-8000-000000000016',
  answerable: true,
};

const reportedBy = '2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099';

const sessions = [
  {
    reportedBy,
    sessionId: 'session-ask-layout-12',
    reporterName: 'otter',
    benchId: 'mac-mini',
    harness: 'claude-code',
    hue: 'teal',
    machine: 'mac-mini',
  },
  {
    reportedBy,
    sessionId: 'session-ask-banner-13',
    reporterName: 'heron',
    benchId: 'dash-spare',
    harness: 'claude-code',
    hue: 'amber',
    machine: 'dash-spare',
  },
  {
    reportedBy,
    sessionId: 'session-ask-repeat-16',
    reporterName: 'wren',
    benchId: 'mac-mini',
    harness: 'claude-code',
    hue: 'teal',
    machine: 'mac-mini',
  },
] satisfies StubSession[];

/** The Needs you items whose agent sent a full question, by the name tests open them with. */
export class StubAskItems {
  static readonly NAMES = ['ask-layout', 'ask-banner', 'ask-repeat'] as const;

  /** The session behind an ask item, `null` for any other session. */
  static sessionOf(sessionId: string): StubSession | null {
    return sessions.find((entry) => entry.sessionId === sessionId) ?? null;
  }

  static isName(name: string): name is (typeof StubAskItems.NAMES)[number] {
    return StubAskItems.NAMES.some((known) => known === name);
  }

  static named(
    name: (typeof StubAskItems.NAMES)[number],
    props: { minutesAgo: number },
  ): StubAskNeedsYouItem {
    const asked = {
      'ask-layout': {
        sessionId: 'session-ask-layout-12',
        id: 'b0000000-0000-4000-8000-000000000014',
        agentId: 'otter',
        text: 'Which layout should the Benches page use for sessions?',
        ask: layoutAsk,
      },
      'ask-banner': {
        sessionId: 'session-ask-banner-13',
        id: 'b0000000-0000-4000-8000-000000000015',
        agentId: 'heron',
        text: 'Call it .github/merge-policy.yml?',
        ask: bannerAsk,
      },
      'ask-repeat': {
        sessionId: 'session-ask-repeat-16',
        id: 'b0000000-0000-4000-8000-000000000017',
        agentId: 'wren',
        text: 'Which one?',
        ask: repeatedAsk,
      },
    }[name];
    const { sessionId } = asked;
    const session = sessions.find((entry) => entry.sessionId === sessionId);

    return {
      id: asked.id,
      reportedBy,
      sessionId,
      agentId: asked.agentId,
      kind: 'needs_input',
      question: { text: asked.text },
      ask: structuredClone(asked.ask),
      where: {
        harness: session?.harness ?? 'claude-code',
        machine: session?.machine ?? null,
        benchId: session?.benchId ?? null,
        reporterName: session?.reporterName ?? 'agent',
        hue: session?.hue ?? 'neutral',
      },
      openedAt: new Date(Date.now() - props.minutesAgo * 60_000).toISOString(),
      resolvedAt: null,
    };
  }
}
