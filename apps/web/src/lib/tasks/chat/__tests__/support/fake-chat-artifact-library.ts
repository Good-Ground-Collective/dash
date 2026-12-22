import type {
  ArtifactLibraryDetail,
  ArtifactLibraryItem,
  ArtifactLibraryList,
} from '#lib/api/artifacts/artifact-library-contracts.ts';
import type { ArtifactLibraryReads } from '#lib/api/artifacts/http-artifact-library.ts';

/** The library a chat reads its cards from, held in memory and listed a page at a time. */
export class FakeChatArtifactLibrary implements ArtifactLibraryReads {
  items: ArtifactLibraryItem[] = [];
  down = false;
  /** Whether reads of one artifact fail while the list still answers. */
  detailsDown = false;
  /** The open question that shows `Artifact 1`, `null` while none does. */
  asking: string | null = null;
  /** When each artifact's first version was reported, by id; else when its newest was. */
  readonly firstReportedAt = new Map<string, Date>();
  /** Held reads wait here until the test lets them answer. */
  hold: Promise<void> | null = null;
  readonly asked: (string | undefined)[] = [];

  list(props: {
    taskId?: string | undefined;
    limit?: number | undefined;
    cursor?: string | undefined;
  }): Promise<ArtifactLibraryList> {
    this.asked.push(props.taskId);
    if (this.down) return Promise.reject(new Error('down'));
    const start = Number(props.cursor ?? 0);
    const end = start + (props.limit ?? 30);
    return Promise.resolve({
      artifacts: this.items.slice(start, end),
      next: end < this.items.length ? String(end) : null,
    });
  }

  find(props: { artifactId: string }): Promise<ArtifactLibraryDetail> {
    const found = this.items.find(
      ({ artifactId }) => artifactId === props.artifactId,
    );
    if (found === undefined || this.detailsDown) {
      return Promise.reject(new Error('down'));
    }
    const asking = found.title === 'Artifact 1' ? this.asking : null;
    const held = this.hold ?? Promise.resolve();
    return held.then(() => ({
      artifactId: found.artifactId,
      title: found.title,
      kind: 'html',
      openComments: 0,
      openQuestionId: asking,
      versions: [
        {
          versionId: found.versionId,
          version: 2,
          title: found.title,
          kind: 'html',
          widths: ['compact'],
          links: null,
          reportedAt:
            this.firstReportedAt.get(found.artifactId) ?? found.reportedAt,
          variants: [{ key: 'b', label: 'B', thumbnails: {} }],
        },
      ],
    }));
  }
}
