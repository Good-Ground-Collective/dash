import { randomUUID } from 'node:crypto';

import type { ArtifactVersionInput } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import type {
  ArtifactCommentInput,
  ArtifactComments,
} from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';
import type { ArtifactLibrary } from '#src/artifacts/repositories/artifact-library/artifact-library.ts';
import type { ArtifactTickets } from '#src/artifacts/repositories/artifact-tickets/artifact-tickets.ts';
import type { ArtifactObjects } from '#src/artifacts/repositories/artifact-objects/artifact-objects.ts';
import type { ArtifactRenders } from '#src/artifacts/repositories/artifact-renders/artifact-renders.ts';
import type { Artifacts } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** The name the owner of both agents goes by. */
export const artifactOwnerName = 'Ada';

/** The name of the second member of the founding workspace, who owns none of the agents. */
export const artifactColleagueName = 'Grace';

/** A workspace other than the founding one, which holds the agents. */
export const otherArtifactWorkspaceId = '00000000-0000-4000-8000-0000000000d1';

/**
 * The principals in the artifact tests: the owner of three agents, one of whose accounts has no
 * name, a colleague in the same workspace, and an agent of the other workspace.
 */
export const artifactPrincipals = {
  owner: '00000000-0000-4000-8000-0000000000c0',
  first: '00000000-0000-4000-8000-0000000000c1',
  second: '00000000-0000-4000-8000-0000000000c2',
  unnamed: '00000000-0000-4000-8000-0000000000c3',
  colleague: '00000000-0000-4000-8000-0000000000c4',
  elsewhere: '00000000-0000-4000-8000-0000000000c5',
} as const;

/** The repositories under test, empty, with the two principals known to them. */
export interface ArtifactWorld {
  readonly objects: ArtifactObjects;
  readonly artifacts: Artifacts;
  readonly renders: ArtifactRenders;
  readonly comments: ArtifactComments;
  readonly tickets: ArtifactTickets;
  readonly library: ArtifactLibrary;
  /** Makes a question `artifactPrincipals.first` asked, and answers its id. */
  question(): Promise<string>;
  /** Closes a question, so a comment on its artifact no longer names it. */
  closeQuestion(questionId: string): Promise<void>;
  /** Sets the time a version was recorded, so tests can put versions at exactly the same moment or at known ones. */
  stampVersion(versionId: string, at: Date): Promise<void>;
  /** Makes a question `artifactPrincipals.first` asked about `ticket`, and answers its id. */
  questionAbout(ticket: string): Promise<string>;
}

/** Calls to the repositories as the tests make them. */
export class ArtifactFixtures {
  static readonly ARTIFACT_ID = '10000000-0000-4000-8000-000000000001';
  static readonly OTHER_ARTIFACT_ID = '10000000-0000-4000-8000-000000000002';
  static readonly DOCUMENT_ARTIFACT_ID = '10000000-0000-4000-8000-000000000003';
  static readonly SHA = 'a'.repeat(64);
  static readonly OTHER_SHA = 'b'.repeat(64);

  /** Version 1 of `ARTIFACT_ID` from the first principal, enveloped as `versionId`. */
  static version(
    versionId: string,
    overrides: Partial<ArtifactVersionInput> = {},
  ): ArtifactVersionInput {
    return {
      principalId: artifactPrincipals.first,
      workspaceId: foundingWorkspaceId,
      versionId,
      artifactId: ArtifactFixtures.ARTIFACT_ID,
      sessionId: 'session-1',
      agentId: null,
      title: 'Login screen',
      kind: 'html',
      links: null,
      audience: 'record',
      version: 1,
      widths: ['compact'],
      variants: [
        {
          key: 'a',
          label: 'Option A',
          sha256: ArtifactFixtures.SHA,
          bytes: 1200,
          mediaType: 'text/html',
        },
      ],
      addresses: [],
      ...overrides,
    };
  }

  /** A general comment on `artifactId` in the founding workspace by the owner, made on version 1, with `overrides` laid over it. */
  static comment(
    artifactId: string,
    overrides: Partial<ArtifactCommentInput> = {},
  ): ArtifactCommentInput {
    return {
      id: randomUUID(),
      workspaceId: foundingWorkspaceId,
      authorUserId: artifactPrincipals.owner,
      artifactId,
      version: 1,
      variantKey: null,
      body: 'The button looks off',
      anchor: null,
      textAnchor: null,
      ...overrides,
    };
  }

  /** An envelope id, `n` apart from the others. */
  static envelope(n: number): string {
    return `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  }
}
