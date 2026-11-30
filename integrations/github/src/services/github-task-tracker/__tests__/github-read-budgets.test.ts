import { describe, expect, it } from 'vitest';

import { GithubReadBudgets } from '#src/services/github-task-tracker/github-read-budgets.ts';

describe('GithubReadBudgets', () => {
  it('reports the installation’s cost and the later reset of two nearly spent hours', () => {
    const budgets = new GithubReadBudgets();
    budgets.installation.record({
      cost: 3,
      remaining: 100,
      resetAt: '2026-11-29T13:00:00Z',
    });
    budgets.token.record({
      cost: 2,
      remaining: 50,
      resetAt: '2026-11-29T13:30:00Z',
    });

    expect(budgets.report()).toEqual({
      cost: { points: 3, remaining: 100, resetAt: '2026-11-29T13:00:00Z' },
      readAgainAfter: '2026-11-29T13:30:00Z',
    });
  });

  it('leaves out the token’s plentiful hour', () => {
    const budgets = new GithubReadBudgets();
    budgets.token.record({
      cost: 1,
      remaining: 4000,
      resetAt: '2026-11-29T13:30:00Z',
    });

    expect(budgets.report()).toEqual({});
  });
});
