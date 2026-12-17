import type {
  agentArtifactKinds,
  agentArtifactMediaTypes,
  agentArtifactWidths,
  AgentArtifact,
} from '@good-ground-collective/agentic-communication-standards';

import type { ArtifactAudience } from '#src/artifacts/definitions/artifact-audiences/artifact-audiences.ts';
import type { ArtifactRenderStatus } from '#src/artifacts/definitions/artifact-render-statuses/artifact-render-statuses.ts';
import type { ArtifactVersionStatus } from '#src/artifacts/definitions/artifact-version-statuses/artifact-version-statuses.ts';

export type ArtifactKind = (typeof agentArtifactKinds)[number];
export type ArtifactWidth = (typeof agentArtifactWidths)[number];
export type ArtifactMediaType = (typeof agentArtifactMediaTypes)[number];
export type ArtifactLinks = NonNullable<AgentArtifact['payload']['links']>;

/** One alternative of an artifact, its content referenced by hash. */
export interface ArtifactVariant {
  key: string;
  label: string;
  description?: string;
  sha256: string;
  bytes: number;
  mediaType: ArtifactMediaType;
}

/** What was wrong with a rejected version. */
export interface ArtifactProblem {
  code: string;
  message: string;
  width?: ArtifactWidth;
}

/** An artifact as the card shows it: the reporting principal's, across all its versions. */
export interface ArtifactRecord {
  id: string;
  principalId: string;
  sessionId: string;
  agentId: string | null;
  title: string;
  kind: ArtifactKind;
  links: ArtifactLinks | null;
  latestVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

/** One version of an artifact, with the title, kind and links it was reported with. */
export interface ArtifactVersionRecord {
  id: string;
  artifactId: string;
  version: number;
  title: string;
  kind: ArtifactKind;
  links: ArtifactLinks | null;
  audience: ArtifactAudience;
  widths: ArtifactWidth[];
  variants: ArtifactVariant[];
  addresses: string[];
  status: ArtifactVersionStatus;
  problems: ArtifactProblem[] | null;
  verdictDeliveredAt: Date | null;
  createdAt: Date;
}

/** The verdict on a settled version, with what the agent's inbox needs to name and file it. `reportedAt` is when the version arrived, which never changes, so the verdict's `emittedAt` is the same on every delivery attempt. */
export interface ArtifactStatusRecord {
  versionId: string;
  artifactId: string;
  sessionId: string;
  version: number;
  state: Exclude<ArtifactVersionStatus, 'pending'>;
  problems: ArtifactProblem[];
  reportedAt: Date;
}

/** What identifies a verdict: the version and the state it settled in, which is all its envelope id is made from. */
export type ArtifactStatusKey = Pick<
  ArtifactStatusRecord,
  'versionId' | 'state'
>;

/** An artifact with every version recorded for it, oldest first, the renders of all of them, and which of the asked-for questions it is attached to, oldest link first and then by question id. */
export interface ArtifactHistory {
  artifact: ArtifactRecord;
  questionIds: string[];
  versions: ArtifactVersionRecord[];
  renders: ArtifactRenderRecord[];
}

/** An artifact that points at one of the tickets asked for, with the ticket it matched by and the name of the account that reported it. */
export interface ArtifactTicketMatch {
  history: ArtifactHistory;
  ref: string;
  reporterName: string;
  /** When its newest accepted version was recorded, which a later pending or rejected version does not move. */
  orderedAt: Date;
}

/** A content object kept for one principal under `<principal>/<sha256>`. */
export interface ArtifactObjectRecord {
  principalId: string;
  sha256: string;
  bytes: number;
  mediaType: ArtifactMediaType;
  objectKey: string;
}

/** One rendering of a variant at a width, as the queue holds it. */
export interface ArtifactRenderRecord {
  id: string;
  versionId: string;
  variantKey: string;
  width: ArtifactWidth;
  status: ArtifactRenderStatus;
  overflowPx: number | null;
  failure: string | null;
  thumbnailSha256: string | null;
  attempts: number;
  claimId: string | null;
}

export interface ArtifactRenderTarget {
  versionId: string;
  variantKey: string;
  width: ArtifactWidth;
}
