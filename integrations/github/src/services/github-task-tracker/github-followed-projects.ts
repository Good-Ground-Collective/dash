import { githubTrackerQueries } from '#src/contracts/github-tracker-queries.ts';
import { githubProjectsByIdDataSchema } from '#src/contracts/github-tracker-response.ts';
import type { GraphqlCall } from '#src/services/github-graphql/github-graphql.ts';
import type { EpicPages } from '#src/services/github-task-tracker/github-epic-pages.ts';
import type { ProjectList } from '#src/services/github-task-tracker/github-project-list.ts';

/** Reads the Projects a person follows by node id, in the order they were asked for. */
export class GithubFollowedProjects {
  /** A followed Project that was deleted, or that `call` can no longer read, is left out rather than failing the read. Nothing is cut off, since every followed Project is asked for. */
  async list(props: {
    call: GraphqlCall;
    ids: readonly string[];
    pages: EpicPages;
  }): Promise<ProjectList> {
    const { pages } = props;
    if (props.ids.length === 0) {
      return { projects: [], truncated: false, pages };
    }
    const data = githubProjectsByIdDataSchema.parse(
      await props.call({
        query: githubTrackerQueries.projectsById,
        variables: { ids: [...props.ids] },
      }),
    );
    return { projects: data.nodes, truncated: false, pages };
  }
}
