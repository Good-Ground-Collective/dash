import type { GithubBody } from '#src/__tests__/support/fake-github.ts';

/** A Project's Status as GitHub answers for a Project item: a single-select value, or null when the item has none. */
export class TrackerStatusNodes {
  static field(name: string | null | undefined): GithubBody | null {
    return name === undefined || name === null ? null : { name };
  }

  /** A ticket's items in Projects, with the Status of the one in Project `projectNumber`. */
  static projectItems(
    status: { projectNumber: number; name: string } | undefined,
  ): GithubBody {
    return {
      nodes:
        status === undefined
          ? []
          : [
              {
                project: { id: `PVT_${status.projectNumber}` },
                status: { name: status.name },
              },
            ],
    };
  }
}
