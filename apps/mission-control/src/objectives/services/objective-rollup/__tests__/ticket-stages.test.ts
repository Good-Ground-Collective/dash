import { describe, expect, it } from 'vitest';

import { TicketStages } from '#src/objectives/services/objective-rollup/ticket-stages.ts';

class Staged {
  static in(...stages: Parameters<typeof TicketStages.finished>[0]['stage'][]) {
    return stages.map((stage) => ({ stage }));
  }
}

describe('TicketStages.counts', () => {
  it('counts done, review and doing, and takes Won’t do tickets out of the total', () => {
    expect(
      TicketStages.counts(
        Staged.in('done', 'done', 'review', 'doing', 'todo', 'wont_do'),
      ),
    ).toEqual({ done: 2, review: 1, doing: 1, total: 5 });
  });

  it('has a total of zero when every ticket is Won’t do', () => {
    expect(TicketStages.counts(Staged.in('wont_do')).total).toBe(0);
  });
});

describe('TicketStages.pickable', () => {
  it('offers To do and Doing tickets, and never Review, Done or Won’t do', () => {
    expect(
      Staged.in('todo', 'doing', 'review', 'done', 'wont_do').map((ticket) =>
        TicketStages.pickable(ticket),
      ),
    ).toEqual([true, true, false, false, false]);
  });
});

describe('TicketStages.allFinished', () => {
  it('is true once every ticket is done or Won’t do', () => {
    expect(TicketStages.allFinished(Staged.in('done', 'wont_do'))).toBe(true);
  });

  it('is false while any ticket is in review or earlier, and for an epic with no tickets', () => {
    expect(TicketStages.allFinished(Staged.in('done', 'review'))).toBe(false);
    expect(TicketStages.allFinished([])).toBe(false);
  });
});
