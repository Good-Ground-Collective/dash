import { inArray, type InferSelectModel } from 'drizzle-orm';

import type { ArtifactToLookAtNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouItemRowMismatchError } from '#src/agents/repositories/needs-you-items/needs-you-item-row-errors.ts';
import type { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type {
  ArtifactHistory,
  ArtifactWidth,
} from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactThumbnailUrls } from '#src/artifacts/contracts/artifact-thumbnail-urls.ts';
import { ArtifactHistories } from '#src/artifacts/repositories/artifacts/artifact-histories.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

type NeedsYouItemRow = InferSelectModel<typeof needsYouItemTable>;

const thumbnailWidths: readonly ArtifactWidth[] = ['compact', 'wide'];

/** `artifact_to_look_at` rows as Needs you shows them, with what the artifact's newest accepted version says. */
export class NeedsYouItemArtifactCardRows {
  /** The items the rows are, in the order given, each titled and thumbnailed as the artifact's newest accepted version shows it and named for the account that reported it. A row whose artifact has no accepted version is left out. The thumbnail is the first variant's `compact` render, else its `wide` one, under `thumbnailOrigin`, and `null` when it has neither or `thumbnailOrigin` is null. Throws `NeedsYouItemRowMismatchError` for a row with no artifact. */
  static async itemsOf(props: {
    executor: DatabaseExecutor;
    rows: NeedsYouItemRow[];
    thumbnailOrigin: string | null;
  }): Promise<ArtifactToLookAtNeedsYouItem[]> {
    if (props.rows.length === 0) {
      return [];
    }
    const artifactIds = props.rows.map((row) =>
      NeedsYouItemArtifactCardRows.artifactId(row),
    );
    const histories = await ArtifactHistories.forArtifacts({
      executor: props.executor,
      artifactIds,
    });
    const names = await NeedsYouItemArtifactCardRows.reporterNames({
      executor: props.executor,
      principalIds: histories.map(({ artifact }) => artifact.principalId),
    });

    return props.rows.flatMap((row) => {
      const history = histories.find(
        ({ artifact }) => artifact.id === row.artifactId,
      );
      const shown = history?.versions.findLast(
        ({ status }) => status === 'accepted',
      );
      if (history === undefined || shown === undefined) {
        return [];
      }
      return [
        {
          id: row.id,
          kind: 'artifact_to_look_at' as const,
          artifactId: history.artifact.id,
          title: shown.title,
          thumbnailUrl: NeedsYouItemArtifactCardRows.thumbnailOf({
            history,
            versionId: shown.id,
            firstVariantKey: shown.variants[0]?.key,
            thumbnailOrigin: props.thumbnailOrigin,
          }),
          agentName: names.get(history.artifact.principalId) ?? '',
          openedAt: row.openedAt.toISOString(),
          resolvedAt: row.resolvedAt?.toISOString() ?? null,
        },
      ];
    });
  }

  private static artifactId(row: NeedsYouItemRow): string {
    if (row.artifactId === null) throw new NeedsYouItemRowMismatchError(row);
    return row.artifactId;
  }

  private static thumbnailOf(props: {
    history: ArtifactHistory;
    versionId: string;
    firstVariantKey: string | undefined;
    thumbnailOrigin: string | null;
  }): string | null {
    const thumbnails = ArtifactThumbnailUrls.ofRenders({
      origin: props.thumbnailOrigin,
      renders: props.history.renders.filter(
        ({ versionId, variantKey }) =>
          versionId === props.versionId && variantKey === props.firstVariantKey,
      ),
    });
    for (const width of thumbnailWidths) {
      const url = thumbnails[width];
      if (url !== undefined) {
        return url;
      }
    }
    return null;
  }

  private static async reporterNames(props: {
    executor: DatabaseExecutor;
    principalIds: string[];
  }): Promise<Map<string, string>> {
    if (props.principalIds.length === 0) {
      return new Map();
    }
    const rows = await props.executor
      .select({ id: userTable.id, name: userTable.name })
      .from(userTable)
      .where(inArray(userTable.id, props.principalIds));
    return new Map(rows.map(({ id, name }) => [id, name]));
  }
}
