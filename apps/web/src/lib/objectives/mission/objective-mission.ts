import { z } from 'zod';
import type {
  MissionItem,
  ObjectiveMissionReport,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { AgentWording } from '#lib/agents/agent-wording.ts';
import type { AgentTone } from '#lib/agents/agent-wording.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import type {
  MissionBucket,
  MissionNextAction,
  MissionPullRow,
  MissionWaiting,
  MissionWave,
} from '#lib/objectives/mission/mission-rows.ts';
import { MissionStop } from '#lib/objectives/mission/mission-stop.ts';
import {
  type MissionBucketKey,
  type MissionState,
  type MissionStopState,
  MissionWording,
} from '#lib/objectives/mission/mission-wording.ts';

const bucketOrder = [
  'startable',
  'inFlight',
  'mergeable',
  'awaitingHuman',
  'blocked',
  'done',
] as const satisfies readonly MissionBucketKey[];

const agentActions = ['start', 'merge', 'remediate', 'close'];

const listedActions = new Set(['start', 'merge', 'remediate', 'close', 'wait']);

interface BucketedItem {
  bucket: MissionBucketKey;
  item: MissionItem;
}

export const objectiveMissionPropsSchema = z.object({
  report: z.custom<ObjectiveMissionReport>(),
  now: z.date().optional(),
});

export type ObjectiveMissionProps = z.input<typeof objectiveMissionPropsSchema>;

/** A mission over an epic as the Objective page shows it: its state, waves, bucket counts, what waits on the viewer, what the orchestrator does next, and where each pull request stands. */
export class ObjectiveMission {
  readonly state: MissionState;
  readonly stateLabel: string;
  readonly stateTone: AgentTone;
  readonly stop: MissionStopState;
  readonly stopLabel: string;
  readonly canStop: boolean;
  readonly stopRequest: MissionStop;
  readonly epic: string;
  readonly harness: string;
  readonly session: string;
  readonly sessionId: string;
  readonly reportedAt: Date;
  readonly waves: MissionWave[];
  readonly buckets: MissionBucket[];
  readonly waiting: MissionWaiting[];
  readonly next: MissionNextAction[];
  readonly pulls: MissionPullRow[];

  constructor(props: ObjectiveMissionProps) {
    const { report, now = new Date() } =
      objectiveMissionPropsSchema.parse(props);
    const { status } = report;
    const items = bucketOrder.flatMap((bucket) =>
      status[bucket].map((item) => ({ bucket, item })),
    );

    this.state = ObjectiveMission.stateOf(status);
    this.stateLabel = MissionWording.stateLabel(this.state);
    this.stateTone = MissionWording.stateTone(this.state);
    this.stopRequest = new MissionStop({
      stop: report.stop,
      complete: this.state === 'complete',
    });
    this.stop = this.stopRequest.stateAt(now);
    this.stopLabel = MissionWording.stopLabel(this.stop);
    this.canStop = this.stopRequest.canAskAt(now);
    this.epic = `Epic ${MissionWording.reference(status.scope.id)} ${status.scope.title}`;
    this.harness = AgentWording.harnessLabel(report.harness);
    this.session = MissionWording.shortSession(report.sessionId);
    this.sessionId = report.sessionId;
    this.reportedAt = report.reportedAt;
    this.waves = ObjectiveMission.wavesOf(items);
    this.buckets = bucketOrder.map((key) => ({
      key,
      label: MissionWording.bucketLabel(key),
      count: status.counts[key],
      tone: MissionWording.bucketTone(key),
    }));
    this.waiting = status.awaitingHuman.map(({ ticket }) => ({
      reference: MissionWording.reference(ticket.id),
      title: ticket.title,
    }));
    this.next = ObjectiveMission.nextOf({ next: status.next, items });
    this.pulls = ObjectiveMission.pullsOf(items);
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
    const agentCanAct = status.next.some((action) =>
      agentActions.includes(action),
    );
    if (status.counts.awaitingHuman > 0 && !agentCanAct) return 'waiting';
    return 'running';
  }

  private static wavesOf(items: BucketedItem[]): MissionWave[] {
    const numbers = [...new Set(items.map(({ item }) => item.wave))].sort(
      (a, b) => a - b,
    );
    const open = numbers.filter((number) =>
      items.some(
        ({ bucket, item }) => item.wave === number && bucket !== 'done',
      ),
    );

    return numbers.map((number) => {
      const members = items.filter(({ item }) => item.wave === number);
      const standing = !open.includes(number)
        ? 'done'
        : number === open[0]
          ? 'now'
          : 'blocked';
      return {
        number,
        standing,
        label: MissionWording.standingLabel(standing),
        total: members.length,
        done: members.filter(({ bucket }) => bucket === 'done').length,
        merged: members.filter(
          ({ item }) => item.pr?.state.toLowerCase() === 'merged',
        ).length,
        inReview: members.filter(
          ({ bucket, item }) =>
            bucket !== 'done' && item.ticket.status === 'in-review',
        ).length,
      };
    });
  }

  private static nextOf(props: {
    next: readonly string[];
    items: BucketedItem[];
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
            )}`,
            title: item.ticket.title,
          })),
        };
      });
  }

  private static pullsOf(items: BucketedItem[]): MissionPullRow[] {
    return items
      .flatMap(({ bucket, item }) => {
        const { pr } = item;
        if (pr === null) return [];
        return [
          {
            key: `${item.ticket.id}:${String(pr.number)}`,
            number: pr.number,
            reference: MissionWording.reference(pr.number),
            href: pr.url.startsWith('https://') ? pr.url : null,
            ticketReference: MissionWording.reference(item.ticket.id),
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
