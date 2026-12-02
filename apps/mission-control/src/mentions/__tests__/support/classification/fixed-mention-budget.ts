import type { MentionBudget } from '#src/mentions/services/mention-budget/mention-budget.ts';

/** A budget that is open or used up as the test says. */
export class FixedMentionBudget implements MentionBudget {
  reached = false;

  async standing() {
    return {
      month: '2026-12',
      spentMicroUsd: 0,
      capMicroUsd: 1000,
      reached: this.reached,
    };
  }
}
