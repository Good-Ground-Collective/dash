import { z } from 'zod';

export const imageMediaTypes = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
] as const;

/** One variant of an accepted version, as Mission Control describes it. The object key says where its bytes are in the bucket. */
export const artifactVariantMetadataSchema = z.object({
  key: z.string(),
  mediaType: z.enum([
    'text/html',
    'text/markdown',
    'text/vnd.mermaid',
    ...imageMediaTypes,
  ]),
  sha256: z.string(),
  bytes: z.number().int(),
  objectKey: z.string().min(1),
});

/** What Mission Control answers `GET /api/artifact-origin/versions/:versionId` with. */
export const artifactVersionMetadataSchema = z.object({
  versionId: z.uuid(),
  kind: z.enum(['html', 'image', 'markdown', 'document', 'mermaid']),
  variants: z.array(artifactVariantMetadataSchema),
});

export type ArtifactVariantMetadata = z.infer<
  typeof artifactVariantMetadataSchema
>;

export type ArtifactVersionMetadata = z.infer<
  typeof artifactVersionMetadataSchema
>;
