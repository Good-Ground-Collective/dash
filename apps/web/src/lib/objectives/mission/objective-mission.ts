import {
  missionAgentActions,
  missionBuckets,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';
import type { InitiativeObjective } from '#lib/api/objectives-contracts.ts';
import type {
  MissionChat,
  MissionCover,
  ObjectiveMissionReport,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { AgentWording } from '#lib/agents/agent-wording.ts';
import { MissionChatFacts } from '#lib/objectives/mission/chat/mission-chat-facts.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import type {
  BucketedItem,
  MissionBucket,
  MissionEpicRow,
  MissionNextAction,
  MissionPullRow,
  MissionUnlistedItem,
  MissionWaiting,
  MissionWave,
} from '#lib/objectives/mission/mission-rows.ts';
import { CoveredEpicReport } from '#lib/objectives/mission/covered/covered-epic-report.ts';
import { MissionEpicOrder } from '#lib/objectives/mission/mission-epic-order.ts';
import { MissionUnlistedActions } from '#lib/objectives/mission/mission-unlisted-actions.ts';
import { MissionHealth } from '#lib/objectives/mission/mission-health.ts';
import { MissionStop } from '#lib/objectives/mission/mission-stop.ts';
import {
  type MissionState,
  MissionWording,
} from '#lib/objectives/mission/mission-wording.ts';
import { MissionWaveRows } from '#lib/objectives/mission/waves/mission-wave-rows.ts';

const agentActions = new Set<string>(missionAgentActions);

const listedActions = new Set<string>([...missionAgentActions, 'wait']);

export const objectiveMissionPropsSchema = z.object({
  report: z.custom<ObjectiveMissionReport>(),
  chat: z
    .custom<MissionChat>()
    .nullable()
    .default(null)
    .describe(
      'The mission chat, which names who runs the mission and its cost.',
    ),
  initiative: z
    .custom<InitiativeObjective>()
    .nullable()
    .default(null)
    .describe(
      'The initiative an initiative mission runs over; its `epics` give the Epic order.',
    ),
  epic: z
    .custom<{ id: string; url: string }>()
    .nullable()
    .default(null)
    .describe(
      'The epic the page shows. With a report `coveredBy` an initiative, only its items are kept.',
    ),
});

export type ObjectiveMissionProps = z.input<typeof objectiveMissionPropsSchema>;

/** A mission over an epic or an initiative as the Objective page shows it: its state, waves, bucket counts, what waits on the viewer, what the orchestrator does next, and where each pull request stands. */
export class ObjectiveMission {
  readonly state: MissionState;
  readonly stopRequest: MissionStop;
  readonly health: MissionHealth;
  readonly epic: string;
  /** The initiative whose mission this epic’s page shows its part of, else null. */
  readonly coveredBy: MissionCover | null;
  /** For an initiative mission, its epics in the initiative's order; empty for an epic mission. */
  readonly epicOrder: MissionEpicRow[];
  readonly harness: string;
  readonly session: string;
  readonly sessionId: string;
  readonly receivedAt: Date;
  /** The waves on show: the current epic's beside an Epic order, else every item's. */
  readonly waves: MissionWave[];
  readonly buckets: MissionBucket[];
  readonly waiting: MissionWaiting[];
  readonly next: MissionNextAction[];
  /** Items whose action Dash does not know, outside `next` and `waiting`. */
  readonly unlisted: MissionUnlistedItem[];
  readonly pulls: MissionPullRow[];
  private readonly chatFacts: MissionChatFacts;

  constructor(props: ObjectiveMissionProps) {
    const parsed = objectiveMissionPropsSchema.parse(props);
    const { initiative } = parsed;
    const report = CoveredEpicReport.of(parsed);
    const coveredBy = parsed.epic === null ? null : report.coveredBy;
    const { status, repository } = report;
    const items = missionBuckets.flatMap((bucket) =>
      status[bucket].map((item) => ({ bucket, item })),
    );

    this.state = ObjectiveMission.stateOf(status);
    this.stopRequest = new MissionStop({
      stop: report.stop,
      complete: this.state === 'complete',
    });
    this.health = new MissionHealth({
      state: this.state,
      receivedAt: report.receivedAt,
      goAheadGivenAt: status.run?.goAhead.givenAt ?? null,
    });
    this.epic = ObjectiveMission.titleOf({ status, repository });
    this.coveredBy = coveredBy;
    this.epicOrder =
      coveredBy === null &&
      status.scope.kind === 'initiative' &&
      initiative !== null
        ? MissionEpicOrder.of({
            initiative,
            items,
            epicInFlight: status.epicInFlight,
            repository,
          })
        : [];
    this.harness = AgentWording.harnessLabel(report.harness);
    this.session = MissionWording.shortSession(report.sessionId);
    this.sessionId = report.sessionId;
    this.receivedAt = report.receivedAt;
    this.waves =
      this.epicOrder.length > 0
        ? (this.epicOrder.find(({ state }) => state === 'now')?.waves ?? [])
        : MissionWaveRows.of({
            items,
            repository,
            renumber: coveredBy !== null,
          });
    this.buckets = missionBuckets.map((key) => ({
      key,
      label: MissionWording.bucketLabel(key),
      count: status.counts[key],
      tone: MissionWording.bucketTone(key),
    }));
    this.waiting = ObjectiveMission.waitingOf({ status, repository });
    this.next = ObjectiveMission.nextOf({
      next: status.next,
      items,
      repository,
    });
    this.unlisted = MissionUnlistedActions.of({ items, repository });
    this.pulls = ObjectiveMission.pullsOf({ items, repository });
    this.chatFacts = new MissionChatFacts({ chat: parsed.chat });
  }

  get agent(): MissionChatFacts['agent'] {
    return this.chatFacts.agent;
  }

  get bench(): MissionChatFacts['bench'] {
    return this.chatFacts.bench;
  }

  get token(): MissionChatFacts['token'] {
    return this.chatFacts.token;
  }

  get spendUsd(): MissionChatFacts['spendUsd'] {
    return this.chatFacts.spendUsd;
  }

  get reviewers(): MissionChatFacts['reviewers'] {
    return this.chatFacts.reviewers;
  }

  get pausedAt(): MissionChatFacts['pausedAt'] {
    return this.chatFacts.pausedAt;
  }

  /** The open question the viewer holds from the session running this mission, the one an Answer button opens. */
  openQuestion(questions: readonly OpenQuestion[]): OpenQuestion | null {
    return (
      questions.find(({ item }) => item.sessionId === this.sessionId) ?? null
    );
  }

  private static stateOf(
    status: ObjectiveMissionReport['status'],
  ): MissionState {
    if (status.complete) return 'complete';
    const agentCanAct = status.next.some((action) => agentActions.has(action));
    const unlistedAwaitingHuman = status.awaitingHuman.filter(
      ({ action }) => !MissionUnlistedActions.isKnown(action),
    ).length;
    const humanWork = status.counts.awaitingHuman - unlistedAwaitingHuman;
    if (humanWork > 0 && !agentCanAct) return 'waiting';
    return 'running';
  }

  private static titleOf(props: {
    status: ObjectiveMissionReport['status'];
    repository: string | null;
  }): string {
    const { scope } = props.status;
    return scope.kind === 'initiative'
      ? `Initiative ${scope.title}`
      : `Epic ${MissionWording.reference(scope.id, props.repository)} ${scope.title}`;
  }

  private static waitingOf(props: {
    status: ObjectiveMissionReport['status'];
    repository: string | null;
  }): MissionWaiting[] {
    return props.status.awaitingHuman
      .filter(({ action }) => MissionUnlistedActions.isKnown(action))
      .map(({ ticket, reasons }) => ({
        id: ticket.id,
        reference: MissionWording.reference(ticket.id, props.repository),
        title: ticket.title,
        reasons: reasons.map((reason) => MissionWording.waitingReason(reason)),
      }));
  }

  private static nextOf(props: {
    next: readonly string[];
    items: BucketedItem[];
    repository: string | null;
  }): MissionNextAction[] {
    return props.next
      .filter((action) => listedActions.has(action))
      .map((action) => {
        const label = MissionWording.actionLabel(action);
        const behind = props.items.filter(({ item }) => item.action === action);
        return {
          action,
          label,
          items: behind.map(({ item }) => ({
            key: item.ticket.id,
            text: `${label} ${MissionWording.reference(
              action === 'merge' && item.pr !== null
                ? item.pr.number
                : item.ticket.id,
              props.repository,
            )}`,
            title: item.ticket.title,
          })),
        };
      });
  }

  private static pullsOf(props: {
    items: BucketedItem[];
    repository: string | null;
  }): MissionPullRow[] {
    return props.items
      .flatMap(({ bucket, item }) => {
        const { pr } = item;
        if (pr === null) return [];
        return [
          {
            key: `${item.ticket.id}:${String(pr.number)}`,
            number: pr.number,
            reference: MissionWording.reference(pr.number),
            href: pr.url.startsWith('https://') ? pr.url : null,
            ticketReference: MissionWording.reference(
              item.ticket.id,
              props.repository,
            ),
            ticketTitle: item.ticket.title,
            bucket,
            verdict: MissionWording.bucketLabel(bucket),
            verdictTone: MissionWording.bucketTone(bucket),
            reasons: item.reasons.map(({ code, detail }) => ({
              word: MissionWording.reason(code),
              detail,
            })),
            pullState: MissionWording.pullState(pr),
          },
        ];
      })
      .sort((a, b) => a.number - b.number);
  }
}
