import type {
  GithubBody,
  GithubJson,
} from '#src/__tests__/support/fake-github.ts';
import { TrackerNodes } from '#src/__tests__/support/tracker-nodes.ts';

/** GraphQL answers for the queries that look Projects up by id or list the ones a person may follow. */
export class ProjectNodes {
  /** What `nodes(ids:)` answers for Projects: each id's Project, or null for one that is gone. */
  static byId(props: { nodes: (GithubJson | null)[] }): GithubBody {
    return {
      data: { rateLimit: TrackerNodes.rateLimit(), nodes: props.nodes },
    };
  }

  /** One page of the Projects a person may choose from, for an organisation or a user. A cursor means another page follows. */
  static choices(props: {
    owner: 'organization' | 'user';
    numbers: number[];
    endCursor?: string | null;
  }): GithubBody {
    const endCursor = props.endCursor ?? null;
    return {
      data: {
        rateLimit: TrackerNodes.rateLimit(),
        [props.owner]: {
          projectsV2: {
            pageInfo: { hasNextPage: endCursor !== null, endCursor },
            nodes: props.numbers.map((number) => ({
              id: `PVT_${number}`,
              number,
              title: `Initiative ${number}`,
            })),
          },
        },
      },
    };
  }
}
