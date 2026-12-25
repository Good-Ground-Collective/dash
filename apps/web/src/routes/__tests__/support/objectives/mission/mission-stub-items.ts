import type { MissionItem } from '#lib/api/objective-missions/objective-mission-contracts.ts';

const defaultEpicId = '41';

export type StubTicketStatus = MissionItem['ticket']['status'];

export interface StubMissionItem {
  ticket: {
    id: string;
    title: string;
    status: StubTicketStatus;
    epicId: string;
  };
  wave: number;
  plannedWave?: number;
  action: string;
  pr: {
    number: number;
    url: string;
    state: string;
    isDraft: boolean;
    headSha: string;
    baseRefName: string;
  } | null;
  reasons: { code: string; detail: string }[];
}

export interface StubMissionBuckets {
  startable: StubMissionItem[];
  inFlight: StubMissionItem[];
  mergeable: StubMissionItem[];
  awaitingHuman: StubMissionItem[];
  blocked: StubMissionItem[];
  done: StubMissionItem[];
}

/** The tickets `ObjectivesMissionStub` reports, as `mission status` v1 spells them. */
export class MissionStubItems {
  /** Public launch mid-run: epic 13 done, 10 in flight, 11 next, 12 later, and 77, which the initiative doesn't list, startable. */
  static initiative(): StubMissionBuckets {
    const inEpic = (
      epicId: string,
      props: Parameters<typeof MissionStubItems.item>[0],
    ) => MissionStubItems.item({ ...props, epicId });
    return {
      startable: [
        inEpic('77', {
          id: '770',
          title: 'Collect launch feedback',
          wave: 0,
          action: 'start',
        }),
      ],
      inFlight: [
        inEpic('10', {
          id: '107',
          title: 'Rate-limit passkey prompts',
          wave: 1,
          status: 'in-progress',
        }),
      ],
      mergeable: [
        inEpic('10', {
          id: '104',
          title: 'Persist the passkey list',
          wave: 1,
          status: 'in-review',
          action: 'merge',
          pr: 63,
          reasons: [{ code: 'policy-ready', detail: 'Approved and green.' }],
        }),
      ],
      awaitingHuman: [
        inEpic('10', {
          id: '105',
          title: 'Name for the recovery screen',
          wave: 1,
          status: 'in-review',
          action: 'human',
          pr: 64,
          reasons: [
            { code: 'verdict-not-approved', detail: 'A person has to pick.' },
            { code: 'reviewer-usage-limit', detail: 'resets 07:00 UTC' },
            { code: 'verdict-not-approved', detail: 'A person has to pick.' },
          ],
        }),
      ],
      blocked: MissionStubItems.initiativeBlocked(),
      done: MissionStubItems.initiativeDone(),
    };
  }

  /** The ticket id of the `unlisted` item: `owner/repo#n` from another repository, 183 characters long. */
  static longQualifiedId(): string {
    return `other-org/${'long-repository-name-'.repeat(8)}#4821`;
  }

  /** An in-flight ticket from another repository whose action, `abandon`, Dash has no words for. */
  static unlisted(): StubMissionItem {
    return MissionStubItems.item({
      id: MissionStubItems.longQualifiedId(),
      title: 'Retire the old sync worker',
      wave: 1,
      status: 'in-progress',
      action: 'abandon',
    });
  }

  static item(props: {
    id: string;
    epicId?: string;
    title: string;
    wave: number;
    status?: StubTicketStatus;
    action?: string;
    pr?: number;
    state?: string;
    draft?: boolean;
    reasons?: { code: string; detail: string }[];
  }): StubMissionItem {
    return {
      ticket: {
        id: props.id,
        title: props.title,
        status: props.status ?? 'todo',
        epicId: props.epicId ?? defaultEpicId,
      },
      wave: props.wave,
      action: props.action ?? 'none',
      pr:
        props.pr === undefined
          ? null
          : {
              number: props.pr,
              url: `https://github.com/orchard/sync/pull/${String(props.pr)}`,
              state: props.state ?? 'open',
              isDraft: props.draft ?? false,
              headSha: 'abc123def4567890abc123def4567890abc12345',
              baseRefName: 'main',
            },
      reasons: props.reasons ?? [],
    };
  }

  private static initiativeBlocked(): StubMissionItem[] {
    const inEpic = (
      epicId: string,
      props: Parameters<typeof MissionStubItems.item>[0],
    ) => MissionStubItems.item({ ...props, epicId });
    return [
      inEpic('10', {
        id: '108',
        title: 'Offer a recovery e-mail',
        wave: 1,
        reasons: [{ code: 'waiting-on-blocker', detail: 'Waiting on 104.' }],
      }),
      inEpic('10', {
        id: '106',
        title: 'Retire the password field',
        wave: 2,
        reasons: [{ code: 'waiting-on-blocker', detail: 'Waiting on 104.' }],
      }),
      inEpic('11', {
        id: '110',
        title: 'Pick a payment provider',
        wave: 0,
        reasons: [
          { code: 'epic-not-in-flight', detail: 'Epic not in flight.' },
        ],
      }),
      inEpic('12', {
        id: '120',
        title: 'Status check page',
        wave: 0,
        reasons: [
          { code: 'epic-not-in-flight', detail: 'Epic not in flight.' },
        ],
      }),
    ];
  }

  private static initiativeDone(): StubMissionItem[] {
    const inEpic = (
      epicId: string,
      props: Parameters<typeof MissionStubItems.item>[0],
    ) => MissionStubItems.item({ ...props, epicId });
    return [
      inEpic('10', {
        id: '100',
        title: 'Hash recovery codes',
        wave: 0,
        status: 'done',
        pr: 58,
        state: 'merged',
      }),
      inEpic('13', {
        id: '130',
        title: 'Remove the old form',
        wave: 0,
        status: 'done',
        pr: 59,
        state: 'merged',
      }),
    ];
  }
}
