import {
  agentArtifactKinds,
  agentArtifactMediaTypes,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type {
  ArtifactKind,
  ArtifactVariant,
} from '#src/artifacts/contracts/artifact-records.ts';

/** An accepted version as the artifact origin finds it: what it holds and whose bucket objects it is. */
export interface ArtifactOriginVersionRecord {
  versionId: string;
  principalId: string;
  kind: ArtifactKind;
  variants: ArtifactVariant[];
}

/** What the artifact origin needs to serve one accepted version, and nothing more. */
export const artifactOriginVersionResponseSchema = z.object({
  versionId: z.uuid(),
  kind: z.enum(agentArtifactKinds),
  variants: z.array(
    z.object({
      key: z.string(),
      mediaType: z.enum(agentArtifactMediaTypes),
      sha256: z.string(),
      bytes: z.number().int(),
      objectKey: z
        .string()
        .describe('Where the variant lives in the artifact bucket.'),
    }),
  ),
});

export type ArtifactOriginVersionResponse = z.infer<
  typeof artifactOriginVersionResponseSchema
>;
