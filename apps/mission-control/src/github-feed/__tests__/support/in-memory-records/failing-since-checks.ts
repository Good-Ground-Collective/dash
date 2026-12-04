import type { GithubRecords } from '#src/github-feed/contracts/github-records.ts';

/** How in-memory records keep the time a check first failed. */
export class FailingSinceChecks {
  /** A check keeps the time it first failed only across consecutive failing reads; a pending, success, neutral or skipped read clears it. As the table's upsert does. */
  static carry(props: {
    read: GithubRecords['checks'];
    stored: GithubRecords['checks'];
    now: Date;
  }): GithubRecords['checks'] {
    const key = (check: GithubRecords['checks'][number]) =>
      `${check.subjectNodeId}:${check.name}`;
    const failingBefore = new Map(
      props.stored
        .filter((check) => check.state === 'failure')
        .map((check) => [key(check), check.failingSince]),
    );
    return props.read.map((check) => ({
      ...check,
      failingSince:
        check.state === 'failure'
          ? (failingBefore.get(key(check)) ?? props.now.toISOString())
          : null,
    }));
  }
}
