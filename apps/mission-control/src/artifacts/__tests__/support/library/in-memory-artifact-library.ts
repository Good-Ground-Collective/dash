import { z } from 'zod';

import { artifactPrincipals } from '#src/artifacts/__tests__/support/artifact-world.ts';
import type { InMemoryArtifacts } from '#src/artifacts/__tests__/support/in-memory-artifacts.ts';
import type {
  ArtifactLibraryDetail,
  ArtifactLibraryListRequest,
  ArtifactLibraryPage,
  ArtifactLibraryPosition,
} from '#src/artifacts/contracts/artifact-library-records.ts';
import type { ArtifactLibrary } from '#src/artifacts/repositories/artifact-library/artifact-library.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

type LibraryArtifacts = Pick<
  InMemoryArtifacts,
  'all' | 'versions' | 'historiesOf' | 'links' | 'workspaces'
>;

const inMemoryArtifactLibraryPropsSchema = z.object({
  artifacts: z.custom<LibraryArtifacts>(),
  owners: z
    .record(z.string(), z.string())
    .default({
      [artifactPrincipals.first]: artifactPrincipals.owner,
      [artifactPrincipals.second]: artifactPrincipals.owner,
      [artifactPrincipals.unnamed]: artifactPrincipals.owner,
    })
    .describe('The person who owns each reporting principal, by principal id.'),
  names: z
    .record(z.string(), z.string())
    .default({
      [artifactPrincipals.first]: 'Agent one',
      [artifactPrincipals.second]: 'Agent two',
      [artifactPrincipals.unnamed]: '',
    })
    .describe('The name of each reporting principal, by principal id.'),
  taskSessions: z
    .record(z.string(), z.string())
    .default({})
    .describe(
      'The agent session of each task, by task id. A task not listed has none.',
    ),
  taskWorkspaces: z
    .record(z.string(), z.string())
    .default({})
    .describe(
      'The workspace of each task outside the founding one, by task id.',
    ),
});

/** The artifact library held in memory, with the same rules as the Postgres repository. */
export class InMemoryArtifactLibrary implements ArtifactLibrary {
  private readonly artifacts: LibraryArtifacts;
  private readonly owners: Record<string, string>;
  private readonly names: Record<string, string>;
  private readonly taskSessions: Record<string, string>;
  private readonly taskWorkspaces: Record<string, string>;

  constructor(props: z.input<typeof inMemoryArtifactLibraryPropsSchema>) {
    const parsed = inMemoryArtifactLibraryPropsSchema.parse(props);
    this.artifacts = parsed.artifacts;
    this.owners = parsed.owners;
    this.names = parsed.names;
    this.taskSessions = parsed.taskSessions;
    this.taskWorkspaces = parsed.taskWorkspaces;
  }

  async list(props: ArtifactLibraryListRequest): Promise<ArtifactLibraryPage> {
    const matching = (await this.shown(props.workspaceId))
      .filter(
        ({ shown }) => props.kind === undefined || shown.kind === props.kind,
      )
      .filter(
        ({ shown }) =>
          props.query === undefined ||
          shown.title.toLowerCase().includes(props.query.toLowerCase()),
      )
      .filter(
        ({ artifact }) =>
          props.taskId === undefined ||
          artifact.sessionId ===
            this.sessionOfTask(props.taskId, props.workspaceId),
      )
      .filter(
        ({ position }) =>
          props.before === undefined ||
          InMemoryArtifactLibrary.compare(position, props.before) < 0,
      );

    const page = matching.slice(0, props.limit);
    const last = page.at(-1);
    const histories = await this.artifacts.historiesOf(
      page.map(({ artifact }) => artifact),
    );

    return {
      entries: page.flatMap(({ artifact, position }, index) => {
        const history = histories[index];
        return history === undefined
          ? []
          : [
              {
                history,
                reportedAt: position.reportedAt,
                reporterName: this.names[artifact.principalId] ?? '',
              },
            ];
      }),
      next:
        matching.length > props.limit && last !== undefined
          ? last.position
          : null,
    };
  }

  async find(props: {
    workspaceId: string;
    readerUserId: string;
    artifactId: string;
  }): Promise<ArtifactLibraryDetail | null> {
    const found = (await this.shown(props.workspaceId)).find(
      ({ artifact }) => artifact.id === props.artifactId,
    );
    if (found === undefined) {
      return null;
    }

    const [history] = await this.artifacts.historiesOf([found.artifact]);
    if (history === undefined) {
      return null;
    }
    return {
      history,
      reportedAt: found.position.reportedAt,
      reporterName: this.names[found.artifact.principalId] ?? '',
      openQuestionId:
        this.owners[found.artifact.principalId] === props.readerUserId
          ? this.artifacts.links.openQuestionOf(found.artifact.id)
          : null,
    };
  }

  /** The session of the workspace's task, or `undefined` for a task with none or of another workspace. */
  private sessionOfTask(
    taskId: string,
    workspaceId: string,
  ): string | undefined {
    const held = this.taskWorkspaces[taskId] ?? foundingWorkspaceId;
    return held === workspaceId ? this.taskSessions[taskId] : undefined;
  }

  /** The workspace's artifacts that have an accepted version, newest accepted version first. */
  private async shown(workspaceId: string) {
    const rows = [];
    for (const artifact of this.artifacts.all()) {
      const versions = await this.artifacts.versions({
        artifactId: artifact.id,
      });
      const shown = versions.findLast(({ status }) => status === 'accepted');
      if (
        shown !== undefined &&
        this.artifacts.workspaces.of(artifact.id) === workspaceId
      ) {
        rows.push({
          artifact,
          shown,
          position: {
            reportedAt: shown.createdAt.toISOString(),
            artifactId: artifact.id,
          },
        });
      }
    }
    return rows.toSorted((left, right) =>
      InMemoryArtifactLibrary.compare(right.position, left.position),
    );
  }

  private static compare(
    left: ArtifactLibraryPosition,
    right: ArtifactLibraryPosition,
  ): number {
    return (
      Date.parse(left.reportedAt) - Date.parse(right.reportedAt) ||
      left.artifactId.localeCompare(right.artifactId)
    );
  }
}
