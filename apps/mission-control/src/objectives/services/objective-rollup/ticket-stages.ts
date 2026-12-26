import type { TicketRecord } from '#src/objectives/contracts/objective-records.ts';

/** Tickets in each stage that counts toward progress, out of a total that leaves Won't do out. */
export interface StageCounts {
  done: number;
  review: number;
  doing: number;
  total: number;
}

/**
 * What an epic's tickets being in To do, Doing, Review, Verification, Done or Won't do means for
 * its progress and for what to pick up next.
 */
export class TicketStages {
  /** Done and Won't do are over. Anything else, Verification included, is still open work. */
  static finished(ticket: Pick<TicketRecord, 'stage'>): boolean {
    return ticket.stage === 'done' || ticket.stage === 'wont_do';
  }

  /**
   * Only To do and Doing work is for the person to pick up; Review and Verification are already
   * past them.
   */
  static pickable(ticket: Pick<TicketRecord, 'stage'>): boolean {
    return ticket.stage === 'todo' || ticket.stage === 'doing';
  }

  /** True for an epic with tickets, all of them over. */
  static allFinished(tickets: readonly Pick<TicketRecord, 'stage'>[]): boolean {
    return (
      tickets.length > 0 &&
      tickets.every((ticket) => TicketStages.finished(ticket))
    );
  }

  /**
   * How many tickets are done, in review and doing, out of every ticket but those in Won't do,
   * which were never going to be done and so leave the total. Verification counts as done.
   */
  static counts(tickets: readonly Pick<TicketRecord, 'stage'>[]): StageCounts {
    const counted = tickets.filter(({ stage }) => stage !== 'wont_do');
    const inStage = (stage: TicketRecord['stage']) =>
      counted.filter((ticket) => ticket.stage === stage).length;
    return {
      done: inStage('done') + inStage('verification'),
      review: inStage('review'),
      doing: inStage('doing'),
      total: counted.length,
    };
  }
}
