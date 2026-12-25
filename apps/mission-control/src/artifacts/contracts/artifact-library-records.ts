import type {
  ArtifactHistory,
  ArtifactKind,
} from '#src/artifacts/contracts/artifact-records.ts';

/** A place in the artifact library's order: when the newest accepted version of an artifact was reported, as an ISO time with the database's precision, and the artifact's id. */
export interface ArtifactLibraryPosition {
  reportedAt: string;
  artifactId: string;
}

/** An artifact the library lists, with every version recorded for it. It is shown as its newest accepted version shows it, reported at `reportedAt`, by the account named `reporterName`, which is empty when the account has no name. */
export interface ArtifactLibraryEntry {
  history: ArtifactHistory;
  reportedAt: string;
  reporterName: string;
}

/** One page of the library, newest first. `next` is where the page after it starts, or null on the last page. */
export interface ArtifactLibraryPage {
  entries: ArtifactLibraryEntry[];
  next: ArtifactLibraryPosition | null;
}

/** One artifact of the library with the open question that shows it, if there is one the reader may read. */
export interface ArtifactLibraryDetail extends ArtifactLibraryEntry {
  openQuestionId: string | null;
}

/** What narrows a page of the library: the workspace whose it is, how many artifacts, where to start after, and the kind and title text the newest accepted version must match. */
export interface ArtifactLibraryListRequest {
  workspaceId: string;
  limit: number;
  before?: ArtifactLibraryPosition | undefined;
  kind?: ArtifactKind | undefined;
  query?: string | undefined;
  /** Only the workspace's artifacts made in the session of this task. */
  taskId?: string | undefined;
}
