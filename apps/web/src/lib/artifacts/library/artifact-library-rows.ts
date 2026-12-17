import type { ArtifactLibraryItem } from '#lib/api/artifacts/artifact-library-contracts.ts';
import { ArtifactLibraryWording } from '#lib/artifacts/library/artifact-library-wording.ts';
import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';

/** One artifact in the Artifacts list. */
export interface ArtifactLibraryRow {
  id: string;
  href: string;
  title: string;
  /** “Document”. */
  kind: string;
  /** “juniper · acme/app#11 · 3h ago”. */
  byline: string;
  /** “v2”, with “· 2 open comments” when some are open. */
  meta: string;
  thumbnailUrl: string | null;
  hasOpenComments: boolean;
}

/** The artifacts of a page of the list, as the list words them. */
export class ArtifactLibraryRows {
  static of(props: {
    artifacts: readonly ArtifactLibraryItem[];
    now: Date;
  }): ArtifactLibraryRow[] {
    return props.artifacts.map((artifact) => ({
      id: artifact.artifactId,
      href: `/artifacts/${encodeURIComponent(artifact.artifactId)}`,
      title: artifact.title,
      kind: ArtifactLibraryWording.kind(artifact.kind),
      byline: ArtifactLibraryWording.byline({
        agent: artifact.agent,
        ticket: artifact.ticket,
        at: artifact.reportedAt,
        now: props.now,
      }),
      meta:
        artifact.openComments === 0
          ? ArtifactsWording.version(artifact.version)
          : `${ArtifactsWording.version(artifact.version)} · ${ArtifactsWording.openComments(artifact.openComments).toLowerCase()}`,
      thumbnailUrl:
        artifact.thumbnails.compact ?? artifact.thumbnails.wide ?? null,
      hasOpenComments: artifact.openComments > 0,
    }));
  }
}
