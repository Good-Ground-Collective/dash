import { TrackerRateLimitedError } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { GithubReadBudget } from '#src/services/github-task-tracker/github-read-budget.ts';

const resetAt = '2026-11-29T13:00:00Z';

describe('GithubReadBudget', () => {
  it('reports the points spent so far and what GitHub left after the last query', () => {
    const budget = new GithubReadBudget();
    budget.record({ cost: 1, remaining: 4999, resetAt });
    budget.record({ cost: 4, remaining: 4995, resetAt });

    expect(budget.report()).toEqual({
      cost: { points: 5, remaining: 4995, resetAt },
    });
  });

  it('reports nothing before any query', () => {
    expect(new GithubReadBudget().report()).toEqual({});
  });

  it('asks to read again after the reset once fewer than 500 points are left', () => {
    const budget = new GithubReadBudget();

    budget.record({ cost: 1, remaining: 500, resetAt });
    expect(budget.report().readAgainAfter).toBeUndefined();

    budget.record({ cost: 1, remaining: 499, resetAt });
    expect(budget.report().readAgainAfter).toBe(resetAt);
  });

  it('allows another query while 500 points are left and refuses one below', () => {
    const budget = new GithubReadBudget();
    budget.record({ cost: 1, remaining: 500, resetAt });

    expect(() => {
      budget.assertRoom();
    }).not.toThrow();

    budget.record({ cost: 1, remaining: 499, resetAt });
    expect(() => {
      budget.assertRoom();
    }).toThrow(TrackerRateLimitedError);
  });
});
