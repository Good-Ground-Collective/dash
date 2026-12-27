import type {
  AttentionItem,
  AttentionReason,
  BlockedReason,
  IdleReason,
  OverdueReason,
} from '#src/objectives/contracts/objective-attention/objective-attention.ts';
import type {
  DependencyRecord,
  TicketRecord,
} from '#src/objectives/contracts/objective-records.ts';
import { WorkingDays } from '#src/objectives/services/objective-attention/working-days.ts';
import { TicketStages } from '#src/objectives/services/objective-rollup/ticket-stages.ts';
import { TicketRef } from '#src/tickets/definitions/ticket-refs/ticket-ref.ts';

const idleAfterWorkingDays = 3;
const reasonRank = { blocked: 0, overdue: 1, idle: 2 } as const;

/** When and where the person is reading from. */
interface Moment {
  now: Date;
  timeZone: string;
}

/** Which tickets of an objective are stuck, and why. Only open, unfinished tickets ever are. */
export class AttentionRules {
  /**
   * The stuck tickets of `epics`: blocked first, then overdue, then idle, and within each in the
   * order of `epics` and of each epic's tickets. `tickets` is every ticket of the connection, so a
   * blocker outside the objective is found too.
   */
  static items(
    props: Moment & {
      epics: readonly { id: string; title: string }[];
      tickets: readonly TicketRecord[];
      edges: readonly DependencyRecord[];
    },
  ): AttentionItem[] {
    const stored = new Map(props.tickets.map((each) => [each.nodeId, each]));
    const edgesOf = Map.groupBy(
      props.edges,
      ({ ticketNodeId }) => ticketNodeId,
    );
    const ticketsOf = Map.groupBy(
      props.tickets,
      ({ epicNodeId }) => epicNodeId,
    );

    const items = props.epics.flatMap((epic) =>
      (ticketsOf.get(epic.id) ?? [])
        .filter((ticket) => AttentionRules.open(ticket))
        .toSorted((left, right) => left.position - right.position)
        .flatMap((ticket): AttentionItem[] => {
          const blockers = (edgesOf.get(ticket.nodeId) ?? []).flatMap(
            ({ blockedByNodeId }) => stored.get(blockedByNodeId) ?? [],
          );
          const reasons = AttentionRules.reasons({
            ...props,
            ticket,
            blockers,
          });
          return reasons.length === 0
            ? []
            : [{ ticket: AttentionRules.listed(ticket, epic), reasons }];
        }),
    );
    return items.toSorted(
      (left, right) => AttentionRules.rank(left) - AttentionRules.rank(right),
    );
  }

  /** Lists the blockers that are not Done or Won't do. */
  static blocked(blockers: readonly TicketRecord[]): BlockedReason | null {
    const by = blockers
      .filter((blocker) => !TicketStages.finished(blocker))
      .map((blocker) => ({
        id: blocker.nodeId,
        ref: TicketRef.label(blocker.url),
        title: blocker.title,
      }))
      .toSorted((left, right) =>
        left.ref.localeCompare(right.ref, 'en', { numeric: true }),
      );
    return by.length === 0 ? null : { kind: 'blocked', by };
  }

  /** A ticket is overdue from the day after its due date. */
  static overdue(
    props: Moment & { ticket: TicketRecord },
  ): OverdueReason | null {
    const { dueDate } = props.ticket;
    if (dueDate === null) {
      return null;
    }
    const today = WorkingDays.dateIn({
      instant: props.now,
      timeZone: props.timeZone,
    });
    const days = WorkingDays.daysBetween(dueDate, today);
    return days > 0 ? { kind: 'overdue', dueDate, days } : null;
  }

  /** Only work someone has started, in Doing, Review or Verification, can sit idle. */
  static idle(props: Moment & { ticket: TicketRecord }): IdleReason | null {
    const { stage, lastActivityAt } = props.ticket;
    if (stage !== 'doing' && stage !== 'review' && stage !== 'verification') {
      return null;
    }
    const workingDays = WorkingDays.between({
      from: new Date(lastActivityAt),
      to: props.now,
      timeZone: props.timeZone,
    });
    return workingDays >= idleAfterWorkingDays
      ? { kind: 'idle', since: lastActivityAt, workingDays }
      : null;
  }

  private static reasons(
    props: Moment & {
      ticket: TicketRecord;
      blockers: readonly TicketRecord[];
    },
  ): AttentionReason[] {
    return [
      AttentionRules.blocked(props.blockers),
      AttentionRules.overdue(props),
      AttentionRules.idle(props),
    ].filter((reason) => reason !== null);
  }

  private static open(ticket: TicketRecord): boolean {
    return ticket.state === 'open' && !TicketStages.finished(ticket);
  }

  private static listed(
    ticket: TicketRecord,
    epic: { id: string; title: string },
  ): AttentionItem['ticket'] {
    return {
      id: ticket.nodeId,
      title: ticket.title,
      url: ticket.url,
      ref: TicketRef.label(ticket.url),
      epicId: epic.id,
      epicTitle: epic.title,
    };
  }

  /** An item sorts by the first of its reasons. */
  private static rank(item: AttentionItem): number {
    return Math.min(...item.reasons.map(({ kind }) => reasonRank[kind]));
  }
}
