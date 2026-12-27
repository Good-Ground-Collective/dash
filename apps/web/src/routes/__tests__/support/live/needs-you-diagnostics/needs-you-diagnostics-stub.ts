import type { IncomingMessage, ServerResponse } from 'node:http';

interface StubJson {
  status: number;
  body: object;
}

/** The kinds Needs you no longer raises, each counted and linked to where it lives now. */
class RetiredKinds {
  static of(count: number) {
    return [
      {
        kind: 'review_requests',
        label: 'Review requests',
        count,
        reason: 'Not a Needs you kind since #480',
        link: { label: 'GitHub page', href: '/github' },
      },
      {
        kind: 'failing_checks',
        label: 'Failing checks on your pull requests',
        count: 0,
        reason: 'Not a Needs you kind since #480',
        link: { label: 'GitHub page', href: '/github' },
      },
      {
        kind: 'lost_agents',
        label: 'Lost agents',
        count: 2,
        reason: 'Not a Needs you kind since #480',
        link: { label: 'Agents page', href: '/agents' },
      },
      {
        kind: 'jira_due',
        label: 'Jira due dates',
        count: 0,
        reason:
          'Not a Needs you kind since #480, and Dash no longer reads Jira due dates',
        link: { label: 'Jira settings', href: '/settings/integrations/jira' },
      },
      {
        kind: 'orphaned_objectives',
        label: 'Orphaned objectives',
        count: 1,
        reason: 'Not a Needs you kind since #480',
        link: { label: 'Objectives page', href: '/objectives' },
      },
    ];
  }
}

/** The summary Mission Control answers for the candidates it lists: how many of each source, and how many of those were raised. */
class StubSummary {
  static of(candidates: readonly { source: string; outcome: string }[]) {
    const of = (source: string) => {
      const own = candidates.filter((candidate) => candidate.source === source);
      return {
        considered: own.length,
        raised: own.filter(({ outcome }) => outcome === 'raised').length,
      };
    };
    return {
      agentQuestions: of('agent_question'),
      mentions: of('mention'),
      majorBreaks: of('major_break'),
    };
  }
}

const populatedCandidates = [
  {
    source: 'major_break',
    id: 'break-1',
    subject: 'acme-widgets/storefront · ci',
    url: 'https://github.com/acme-widgets/storefront/actions/runs/41',
    decidedAt: '2026-12-04T11:30:00.000Z',
    outcome: 'raised',
    reason: {
      code: 'rule',
      text: 'Raised: your watched-check rule “ci” in acme-* matches this workflow',
    },
    majorBreak: {
      repository: 'acme-widgets/storefront',
      workflow: 'ci',
      runNumber: 41,
      rule: { repository: 'acme-*', pattern: 'ci' },
    },
  },
  {
    source: 'mention',
    id: '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c0001',
    subject: 'acme-widgets/storefront#3 Fix the cart',
    url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
    decidedAt: '2026-12-04T11:05:00.000Z',
    outcome: 'not_raised',
    reason: {
      code: 'below_threshold',
      text: 'Judged 64% likely to need you, below the 70% threshold',
    },
    mention: {
      provider: 'github',
      author: 'grace-example',
      probability: 0.64,
      threshold: 0.7,
      fallbackReason: null,
      override: null,
    },
    settingsHref: '/settings/filtered-mentions',
  },
  {
    source: 'mention',
    id: '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c0002',
    subject: 'DL-10 Synthetic task',
    url: 'https://example.atlassian.net/browse/DL-10?focusedCommentId=1',
    decidedAt: '2026-12-04T10:00:00.000Z',
    outcome: 'raised',
    reason: {
      code: 'unjudged_budget_reached',
      text: 'Raised without a judgment: the month’s budget for judging mentions was used up',
    },
    mention: {
      provider: 'jira',
      author: 'Grace Example',
      probability: null,
      threshold: 0.7,
      fallbackReason: 'budget_reached',
      override: null,
    },
    settingsHref: '/settings/filtered-mentions',
  },
  {
    source: 'major_break',
    id: 'break-2',
    subject: 'acme-widgets/storefront · lint',
    url: 'https://github.com/acme-widgets/storefront/actions/runs/42',
    decidedAt: '2026-12-04T09:30:00.000Z',
    outcome: 'not_raised',
    reason: {
      code: 'no_rule',
      text: 'Not raised: no watched-check rule matches this workflow',
    },
    majorBreak: {
      repository: 'acme-widgets/storefront',
      workflow: 'lint',
      runNumber: 42,
      rule: null,
    },
  },
  {
    source: 'agent_question',
    id: '00000000-0000-4000-8000-0000000000c1',
    subject: 'Which database should the migration target?',
    url: null,
    decidedAt: '2026-12-04T09:00:00.000Z',
    outcome: 'raised',
    reason: { code: 'open', text: 'Open: the agent is waiting on you' },
    agent: { reporterName: 'octo-dev', harness: 'claude-code' },
  },
  {
    source: 'agent_question',
    id: '00000000-0000-4000-8000-0000000000c2',
    subject: 'Ship the draft or wait for review?',
    url: null,
    decidedAt: '2026-12-03T15:00:00.000Z',
    outcome: 'raised',
    reason: {
      code: 'session_ended',
      text: 'Closed: the agent’s session ended',
    },
    agent: { reporterName: 'octo-dev', harness: 'claude-code' },
  },
  {
    source: 'major_break',
    id: 'break-3',
    subject: 'acme-widgets/storefront · deploy',
    url: 'https://github.com/acme-widgets/storefront/actions/runs/40',
    decidedAt: '2026-12-03T08:00:00.000Z',
    outcome: 'not_raised',
    reason: {
      code: 'in_progress',
      text: 'Not raised: no passing or failing result on the newest commit yet (still running, skipped or cancelled); nothing new raised',
    },
    majorBreak: {
      repository: 'acme-widgets/storefront',
      workflow: 'deploy',
      runNumber: 40,
      rule: null,
    },
  },
];

const populated = {
  windowDays: 7,
  mentionThreshold: 0.7,
  majorBreakRecordingStartedAt: '2026-12-02T09:00:00.000Z',
  summary: StubSummary.of(populatedCandidates),
  candidates: populatedCandidates,
  retired: RetiredKinds.of(3),
};

const nothing = {
  windowDays: 7,
  mentionThreshold: 0.7,
  majorBreakRecordingStartedAt: null,
  summary: {
    agentQuestions: { considered: 0, raised: 0 },
    mentions: { considered: 0, raised: 0 },
    majorBreaks: { considered: 0, raised: 0 },
  },
  candidates: [],
  retired: RetiredKinds.of(0),
};

/**
 * Mission Control's `GET /needs-you/diagnostics` for `MissionControlStub`, for the e2e tests'
 * one person. It starts out with candidates from every source, raised and not.
 * `POST /needs-you/__stub/nothing-considered` empties it, as a quiet week does.
 */
export class NeedsYouDiagnosticsStub {
  private quiet = false;

  reset(): void {
    this.quiet = false;
  }

  serve(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): void {
    const reply = this.route({
      pathname: props.url.pathname,
      signedIn: props.signedIn,
    });
    props.response.writeHead(reply.status, {
      'content-type': 'application/json',
    });
    props.response.end(JSON.stringify(reply.body));
  }

  private route(props: { pathname: string; signedIn: boolean }): StubJson {
    if (props.pathname.endsWith('/__stub/nothing-considered')) {
      this.quiet = true;
      return { status: 200, body: {} };
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (props.pathname === '/needs-you/diagnostics') {
      return { status: 200, body: this.quiet ? nothing : populated };
    }
    return { status: 404, body: { code: 'NOT_FOUND' } };
  }

  static serves(pathname: string): boolean {
    return pathname.startsWith('/needs-you/');
  }
}
