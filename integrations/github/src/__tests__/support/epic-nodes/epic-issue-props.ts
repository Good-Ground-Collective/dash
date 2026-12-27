import type { GithubJson } from '#src/__tests__/support/fake-github.ts';

/** An epic assignee as GitHub's `assignees` connection returns one. */
export interface EpicAssignee {
  login: string;
  name?: string | null;
  avatarUrl?: string | null;
}

/** What a fixture epic issue can be given. */
export interface EpicIssueProps {
  number: number;
  labels?: string[];
  repositoryOwner?: string;
  state?: 'OPEN' | 'CLOSED';
  stateReason?: 'COMPLETED' | 'NOT_PLANNED' | 'DUPLICATE';
  tickets?: GithubJson[];
  ticketCount?: number;
  body?: string | null;
  assignees?: EpicAssignee[];
}
