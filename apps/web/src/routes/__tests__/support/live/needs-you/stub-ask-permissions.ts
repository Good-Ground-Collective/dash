import type { StubSession } from './needs-you-items.ts';
import type { StubAskBody } from './stub-ask-dating.ts';

/** The permission block of an ask, as Mission Control puts it on the wire. */
export interface StubAskPermission {
  tool: string;
  command: string;
  cwd: string;
  reason?: string;
  expiresAt: string;
}

const reportedBy = '2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099';

const fixture = {
  context: '',
  questions: [
    {
      question: 'Allow this tool run?',
      header: 'Permission',
      multiSelect: false,
      options: [{ label: 'Allow once' }, { label: 'Deny' }],
    },
  ],
  blocking: true,
};

const multiLine = [
  'cd packages/standards &&',
  'pnpm build && \\',
  '  pnpm --filter @dash/web test -- --run "<img src=x onerror=alert(1)>" \\',
  '  && rm -rf /tmp/dash-build-cache/$(date +%s)-with-a-very-long-unbroken-segment-that-must-wrap-instead-of-scrolling',
].join('\n');

const sessions = [
  {
    reportedBy,
    sessionId: 'session-ask-permission-31',
    reporterName: 'sparrow',
    benchId: 'mac-mini',
    harness: 'claude-code',
    hue: 'teal',
    machine: 'mac-mini',
  },
  {
    reportedBy,
    sessionId: 'session-ask-permission-33',
    reporterName: 'swift',
    benchId: 'dash-spare',
    harness: 'claude-code',
    hue: 'amber',
    machine: 'dash-spare',
  },
] satisfies StubSession[];

/** The permission asks agents sent: one that stays open, a second that arrives later, one already past its expiry one that runs out soon, and one of a colleague’s agent that the viewer may not decide. */
export class StubAskPermissions {
  static readonly NAMES = [
    'ask-permission',
    'ask-permission-next',
    'ask-permission-expired',
    'ask-permission-expiring',
    'ask-permission-watched',
  ] as const;

  static readonly QUESTION_ID = 'c0000000-0000-4000-8000-000000000031';
  static readonly NEXT_QUESTION_ID = 'c0000000-0000-4000-8000-000000000032';
  static readonly EXPIRED_QUESTION_ID = 'c0000000-0000-4000-8000-000000000033';
  static readonly EXPIRING_QUESTION_ID = 'c0000000-0000-4000-8000-000000000034';

  static readonly WATCHED_QUESTION_ID = 'c0000000-0000-4000-8000-000000000035';

  static readonly SESSIONS = sessions;

  static asked() {
    return {
      'ask-permission': {
        sessionId: 'session-ask-permission-31',
        id: 'b0000000-0000-4000-8000-000000000031',
        agentId: 'sparrow',
        text: 'Allow this tool run?',
        asks: [
          StubAskPermissions.ask({
            questionId: StubAskPermissions.QUESTION_ID,
            command: multiLine,
            reason: 'Rebuild the standards package, then run the web tests.',
            expiresInSeconds: 14 * 60 + 30,
          }),
        ],
      },
      'ask-permission-next': {
        sessionId: 'session-ask-permission-33',
        id: 'b0000000-0000-4000-8000-000000000033',
        agentId: 'swift',
        text: 'Allow this tool run?',
        asks: [
          StubAskPermissions.ask({
            questionId: StubAskPermissions.NEXT_QUESTION_ID,
            command: 'git push origin feat/907-permission-request-card',
            expiresInSeconds: 10 * 60,
          }),
        ],
      },
      'ask-permission-expired': {
        sessionId: 'session-ask-permission-31',
        id: 'b0000000-0000-4000-8000-000000000032',
        agentId: 'sparrow',
        text: 'Allow this tool run?',
        asks: [
          StubAskPermissions.ask({
            questionId: StubAskPermissions.EXPIRED_QUESTION_ID,
            command: 'pnpm install',
            expiresInSeconds: -60,
          }),
        ],
      },
      'ask-permission-expiring': {
        sessionId: 'session-ask-permission-31',
        id: 'b0000000-0000-4000-8000-000000000034',
        agentId: 'sparrow',
        text: 'Allow this tool run?',
        asks: [
          StubAskPermissions.ask({
            questionId: StubAskPermissions.EXPIRING_QUESTION_ID,
            command: 'pnpm install',
            expiresInSeconds: 8,
          }),
        ],
      },
      'ask-permission-watched': StubAskPermissions.watched(),
    };
  }

  private static watched() {
    return {
      sessionId: 'session-ask-permission-31',
      id: 'b0000000-0000-4000-8000-000000000035',
      agentId: 'sparrow',
      text: 'Allow this tool run?',
      asks: [
        {
          ...StubAskPermissions.ask({
            questionId: StubAskPermissions.WATCHED_QUESTION_ID,
            command: 'pnpm db:migrate',
            reason: 'Apply the new migration before the tests.',
            expiresInSeconds: 12 * 60,
          }),
          mayAnswer: false,
        },
      ],
    };
  }

  private static ask(props: {
    questionId: string;
    command: string;
    expiresInSeconds: number;
    reason?: string;
  }): StubAskBody {
    const permission: NonNullable<StubAskBody['permission']> = {
      tool: 'Bash',
      command: props.command,
      cwd: '/Users/dev/projects/dash/.claude/worktrees/907',
      expiresInSeconds: props.expiresInSeconds,
    };
    if (props.reason !== undefined) permission.reason = props.reason;
    return { ...fixture, questionId: props.questionId, permission };
  }
}
