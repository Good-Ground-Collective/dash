import type { FakeJiraIssue } from '#src/__tests__/support/fake-jira-contracts.ts';
import {
  epicSetup,
  ideaOnboarding,
  roadmap,
} from '#src/__tests__/support/tracker-jira.ts';

/** Builds the roadmap with the idea and epic replaced by the given overrides. */
export class Roadmaps {
  static with(overrides: {
    idea?: Partial<FakeJiraIssue>;
    epic?: Partial<FakeJiraIssue>;
  }): FakeJiraIssue[] {
    return roadmap.map((issue) => {
      if (issue.key === ideaOnboarding.key) {
        return { ...issue, ...overrides.idea };
      }
      if (issue.key === epicSetup.key) {
        return { ...issue, ...overrides.epic };
      }
      return issue;
    });
  }
}
