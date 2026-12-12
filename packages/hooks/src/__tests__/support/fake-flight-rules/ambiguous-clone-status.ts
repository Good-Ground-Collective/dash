import { FakeFlightRules } from '#src/__tests__/support/fake-flight-rules/fake-flight-rules.js';

/** What flight-rules 3.47 prints for a repository with two local clones, local paths and `clonePath` included. */
export class AmbiguousCloneStatus {
  static readonly CANDIDATES =
    '/Users/example/Developer/a/dash, /Users/example/Developer/b/dash';

  static readonly DETAIL = `example/dash has no single local clone: ${AmbiguousCloneStatus.CANDIDATES}`;

  static printed(): string {
    const base = FakeFlightRules.snapshot();

    return JSON.stringify({
      ...base,
      epicInFlight: '888',
      complete: false,
      counts: { ...base.counts, awaitingHuman: 1 },
      awaitingHuman: [
        {
          ticket: {
            id: '889',
            title: 'Ticket 889',
            status: 'todo',
            epicId: '888',
            repository: 'example/dash',
          },
          wave: 0,
          repository: 'example/dash',
          clonePath: null,
          action: 'human',
          pr: null,
          reasons: [
            {
              code: 'repository-ambiguous-clone',
              detail: AmbiguousCloneStatus.DETAIL,
            },
          ],
          excludedBy: null,
        },
      ],
      repositories: [
        {
          repository: 'example/dash',
          clonePath: '/Users/example/Developer/c/dash',
          signals: 'unread',
          policyMode: null,
          warning: AmbiguousCloneStatus.DETAIL,
        },
      ],
      warnings: [
        'could not look for a clone of example/api: open /Users/example/gone',
      ],
    });
  }
}
