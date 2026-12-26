import type { GithubBody } from '#src/__tests__/support/fake-github.ts';

/** The Status of a ticket's item in Project `projectNumber`, and when the item last changed. */
export interface ProjectItemStatus {
  projectNumber: number;
  name: string;
  updatedAt?: string;
}

/** A Project's Status as GitHub answers for a Project item: a single-select value, or null when the item has none. */
export class TrackerStatusNodes {
  static field(name: string | null | undefined): GithubBody | null {
    return name === undefined || name === null ? null : { name };
  }

  /** A ticket's items in Projects, with the Status of the one in Project `projectNumber`. */
  static projectItems(status: ProjectItemStatus | undefined): GithubBody {
    return {
      nodes:
        status === undefined
          ? []
          : [
              {
                project: { id: `PVT_${status.projectNumber}` },
                updatedAt: status.updatedAt ?? '2026-11-20T09:00:00Z',
                status: { name: status.name },
              },
            ],
    };
  }
}
