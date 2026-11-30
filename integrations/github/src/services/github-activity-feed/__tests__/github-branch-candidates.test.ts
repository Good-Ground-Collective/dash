import { describe, expect, it } from 'vitest';

import { ActivityNodes } from '#src/__tests__/support/activity-nodes.ts';
import { githubPullRequestNodeSchema } from '#src/contracts/github-activity-response.ts';
import { GithubBranchCandidates } from '#src/services/github-activity-feed/github-branch-candidates.ts';

class SearchedWork {
  static pullRequest(props: {
    number: number;
    fullName: string;
    updatedAt: string;
    archived?: boolean;
  }) {
    const archived = props.archived ?? false;
    return githubPullRequestNodeSchema.parse({
      ...ActivityNodes.pullRequestNode({
        number: props.number,
        fullName: props.fullName,
      }),
      updatedAt: props.updatedAt,
      repository: ActivityNodes.repositoryNode({
        fullName: props.fullName,
        archived,
      }),
    });
  }
}

describe('GithubBranchCandidates order', () => {
  it('ranks repositories by the later of their latest push and latest searched work, and leaves archived ones out', () => {
    const candidates = GithubBranchCandidates.from({
      searched: {
        review: [],
        authored: [
          SearchedWork.pullRequest({
            number: 1,
            fullName: 'acme/worked',
            updatedAt: '2026-11-26T12:00:00Z',
          }),
          SearchedWork.pullRequest({
            number: 2,
            fullName: 'acme/both-push-wins',
            updatedAt: '2026-11-26T08:00:00Z',
          }),
          SearchedWork.pullRequest({
            number: 3,
            fullName: 'acme/both-work-wins',
            updatedAt: '2026-11-26T10:00:00Z',
          }),
          SearchedWork.pullRequest({
            number: 4,
            fullName: 'acme/archived',
            updatedAt: '2026-11-26T13:00:00Z',
            archived: true,
          }),
        ],
        assigned: [],
        merged: [],
        truncated: false,
      },
      pushed: [
        { fullName: 'acme/pushed-only', pushedAt: '2026-11-26T09:00:00Z' },
        { fullName: 'acme/both-push-wins', pushedAt: '2026-11-26T11:00:00Z' },
        { fullName: 'acme/both-work-wins', pushedAt: '2026-11-26T07:00:00Z' },
      ],
    });

    expect(candidates).toEqual({
      fullNames: [
        'acme/worked',
        'acme/both-push-wins',
        'acme/both-work-wins',
        'acme/pushed-only',
      ],
      truncated: false,
    });
  });
});
