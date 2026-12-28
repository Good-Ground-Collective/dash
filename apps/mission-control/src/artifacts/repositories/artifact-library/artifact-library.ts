import { and, desc, eq, inArray, isNotNull, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';

import type {
  ArtifactLibraryDetail,
  ArtifactLibraryListRequest,
  ArtifactLibraryEntry,
  ArtifactLibraryPage,
  ArtifactLibraryPosition,
} from '#src/artifacts/contracts/artifact-library-records.ts';
import type { ArtifactKind } from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactQuestionLinks } from '#src/artifacts/repositories/artifact-question-links/artifact-question-links.ts';
import { ArtifactHistories } from '#src/artifacts/repositories/artifacts/artifact-histories.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleArtifactLibraryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** What narrows the library: the workspace always, and any of the rest that is present. */
interface LibraryFilter {
  workspaceId: string;
  artifactId?: string;
  before?: ArtifactLibraryPosition | undefined;
  kind?: ArtifactKind | undefined;
  query?: string | undefined;
  taskId?: string | undefined;
}

/** Everything published in a workspace, read by its members. */
export interface ArtifactLibrary {
  /** The workspace's artifacts that have an accepted version, newest accepted version first and then by artifact id, starting after `before` when given. At most `limit` come back, with where the next page starts. `kind` and `query` are matched against the newest accepted version: its kind, and a title that contains `query` in any case. */
  list(props: ArtifactLibraryListRequest): Promise<ArtifactLibraryPage>;

  /** The artifact with every version recorded for it, or null when it is not the workspace's, does not exist or has no accepted version. `openQuestionId` is the newest open question it is attached to that was asked by an account of the workspace. */
  find(props: {
    workspaceId: string;
    artifactId: string;
  }): Promise<ArtifactLibraryDetail | null>;
}

export class DrizzleArtifactLibrary implements ArtifactLibrary {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleArtifactLibraryPropsSchema>) {
    this.database = drizzleArtifactLibraryPropsSchema.parse(props).database;
  }

  async list(props: ArtifactLibraryListRequest): Promise<ArtifactLibraryPage> {
    const { limit, ...filter } = props;
    return this.database.inWorkspace(filter.workspaceId, async (tx) => {
      const rows = await this.shownRows({
        executor: tx,
        filter,
        limit: limit + 1,
      });
      const page = rows.slice(0, limit);
      const entries = await this.entriesOf({ executor: tx, rows: page });
      const last = page.at(-1);

      return {
        entries,
        next:
          rows.length > limit && last !== undefined
            ? { reportedAt: last.reportedAt, artifactId: last.artifactId }
            : null,
      };
    });
  }

  async find(props: {
    workspaceId: string;
    artifactId: string;
  }): Promise<ArtifactLibraryDetail | null> {
    const { workspaceId, artifactId } = props;
    return this.database.inWorkspace(workspaceId, async (tx) => {
      const rows = await this.shownRows({
        executor: tx,
        filter: { workspaceId, artifactId },
        limit: 1,
      });
      const [entry] = await this.entriesOf({ executor: tx, rows });
      if (entry === undefined) {
        return null;
      }

      const openQuestionId = await ArtifactQuestionLinks.openQuestionOf({
        executor: tx,
        artifactId,
        workspaceId,
      });
      return { ...entry, openQuestionId };
    });
  }

  /** The matching artifacts' ids and the time of their newest accepted version, in library order, at most `limit`. */
  private async shownRows(props: {
    executor: Transaction;
    filter: LibraryFilter;
    limit: number;
  }) {
    const { executor, filter } = props;
    const shown = this.newestAccepted({ executor, filter });

    const conditions: (SQL | undefined)[] = [
      filter.artifactId === undefined
        ? undefined
        : eq(shown.artifactId, filter.artifactId),
      filter.kind === undefined ? undefined : eq(shown.kind, filter.kind),
      filter.query === undefined
        ? undefined
        : sql`strpos(lower(${shown.title}), lower(${filter.query})) > 0`,
      filter.before === undefined
        ? undefined
        : sql`(${shown.reportedAt}, ${shown.artifactId}) < (${filter.before.reportedAt}::timestamptz, ${filter.before.artifactId}::uuid)`,
    ];

    return executor
      .select({
        artifactId: shown.artifactId,
        reportedAt: sql<string>`to_char(${shown.reportedAt} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      })
      .from(shown)
      .where(and(...conditions))
      .orderBy(desc(shown.reportedAt), desc(shown.artifactId))
      .limit(props.limit);
  }

  /** The newest accepted version of each artifact of the workspace, which is how the library shows it. */
  private newestAccepted(props: {
    executor: Transaction;
    filter: LibraryFilter;
  }) {
    const { executor } = props;
    const { workspaceId, taskId } = props.filter;
    const inWorkspace = executor
      .select({ id: artifactTable.id })
      .from(artifactTable)
      .where(
        and(
          eq(artifactTable.workspaceId, workspaceId),
          taskId === undefined
            ? undefined
            : inArray(
                artifactTable.sessionId,
                executor
                  .select({ sessionId: taskTable.sessionId })
                  .from(taskTable)
                  .where(
                    and(
                      eq(taskTable.id, taskId),
                      eq(taskTable.workspaceId, workspaceId),
                      isNotNull(taskTable.sessionId),
                    ),
                  ),
              ),
        ),
      );

    return executor
      .selectDistinctOn([artifactVersionTable.artifactId], {
        artifactId: artifactVersionTable.artifactId,
        title: artifactVersionTable.title,
        kind: artifactVersionTable.kind,
        reportedAt: artifactVersionTable.createdAt,
      })
      .from(artifactVersionTable)
      .where(
        and(
          eq(artifactVersionTable.status, 'accepted'),
          inArray(artifactVersionTable.artifactId, inWorkspace),
        ),
      )
      .orderBy(
        artifactVersionTable.artifactId,
        desc(artifactVersionTable.version),
      )
      .as('shown');
  }

  private async entriesOf(props: {
    executor: Transaction;
    rows: { artifactId: string; reportedAt: string }[];
  }): Promise<ArtifactLibraryEntry[]> {
    const { executor, rows } = props;
    const histories = await ArtifactHistories.forArtifacts({
      executor,
      artifactIds: rows.map(({ artifactId }) => artifactId),
    });

    const reporters = await this.reporterNames({
      executor,
      principalIds: histories.map(({ artifact }) => artifact.principalId),
    });

    return rows.flatMap(({ artifactId, reportedAt }) => {
      const history = histories.find(
        (candidate) => candidate.artifact.id === artifactId,
      );
      return history === undefined
        ? []
        : [
            {
              history,
              reportedAt,
              reporterName: reporters.get(history.artifact.principalId) ?? '',
            },
          ];
    });
  }

  /** The name of each reporting account among `principalIds`, by its id. */
  private async reporterNames(props: {
    executor: Transaction;
    principalIds: string[];
  }): Promise<Map<string, string>> {
    const { executor, principalIds } = props;
    if (principalIds.length === 0) {
      return new Map();
    }
    const rows = await executor
      .select({ id: userTable.id, name: userTable.name })
      .from(userTable)
      .where(inArray(userTable.id, principalIds));
    return new Map(rows.map(({ id, name }) => [id, name]));
  }
}
