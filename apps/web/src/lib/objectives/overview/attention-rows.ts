import type { AgentTone } from '#lib/agents/agent-wording.ts';
import type {
  AttentionItem,
  AttentionReason,
  BlockedReason,
} from '#lib/api/objective-attention/objective-attention-contracts.ts';
import { AttentionWording } from '#lib/objectives/overview/attention-wording.ts';
import type { OverviewAttentionRow } from '#lib/objectives/overview/objective-overview-types.ts';

const reasonTones = {
  blocked: 'bad',
  overdue: 'warn',
  idle: 'muted',
} satisfies Record<AttentionReason['kind'], AgentTone>;

/** A GitHub ref, `owner/repo#12`, told apart into its repository and number. */
const githubRef = /^(?<repository>[^#]+)(?<number>#\d+)$/u;

/** Stuck tickets as Needs attention lists them, one pill for each reason. */
export class AttentionRows {
  static of(items: AttentionItem[]): OverviewAttentionRow[] {
    return items.map(({ ticket, reasons }) => {
      const ref = AttentionRows.shortRef(ticket.ref);
      return {
        id: ticket.id,
        ref,
        title: ticket.title,
        epicTitle: ticket.epicTitle,
        href: ticket.url,
        openName: AttentionWording.openName(ref),
        reasons: reasons.map((reason) => ({
          kind: reason.kind,
          label: AttentionRows.labelOf(reason, ticket.ref),
          tone: reasonTones[reason.kind],
        })),
      };
    });
  }

  private static labelOf(reason: AttentionReason, ticketRef: string): string {
    if (reason.kind === 'blocked') {
      return AttentionRows.blockedLabel(reason, ticketRef);
    }
    if (reason.kind === 'overdue') return AttentionWording.overdue(reason.days);
    return AttentionWording.idle(reason.workingDays);
  }

  /**
   * A blocker in another repository keeps its repository, as its number alone names another ticket.
   */
  private static blockedLabel(
    reason: BlockedReason,
    ticketRef: string,
  ): string {
    const [first] = reason.by;
    const blocker = first?.ref ?? '';
    const sameRepository =
      githubRef.exec(blocker)?.groups?.['repository'] ===
      githubRef.exec(ticketRef)?.groups?.['repository'];
    return AttentionWording.blocked({
      ref: sameRepository ? AttentionRows.shortRef(blocker) : blocker,
      moreCount: reason.by.length - 1,
    });
  }

  /** `#12` for a GitHub ticket, the key for a Jira one. */
  private static shortRef(ref: string): string {
    return githubRef.exec(ref)?.groups?.['number'] ?? ref;
  }
}
