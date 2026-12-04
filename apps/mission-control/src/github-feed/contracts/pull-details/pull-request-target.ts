import type { ConnectionKind } from '#src/github-feed/contracts/github-records.ts';

/** Where a stored pull request lives and how to read it: the connection that reaches it, its installation when that connection is owned, the repository, the number, the title and the head commit it had when last synced. */
export interface PullRequestTarget {
  connectionId: string;
  kind: ConnectionKind;
  installationId: string | null;
  repository: string;
  number: number;
  title: string;
  headSha: string;
}
